// 수정한 JSON 파일을 검증한 뒤 Firestore에 반영한다.
//
// 기본은 "검증만" (dry run) — 실제 반영은 --apply 를 붙여야 한다.
// 검증에서 심각(critical) 항목이 하나라도 있으면 --apply 여도 중단한다.
//
// 사용법:
//   node scripts/import-assets.mjs data/exported/elementary-mid.json
//   node scripts/import-assets.mjs data/exported/elementary-mid.json --apply
//   node scripts/import-assets.mjs <파일> --strict --apply    새 차시 기준으로 빡세게
//
// 검증 규칙은 scripts/lib/validate-assets.mjs 한 곳에 있다.
// Firebase 없이 파일만 검사하려면 scripts/check-assets.mjs 를 쓴다.
//
// 인증: .env.local 의 ADMIN_ID / ADMIN_PW
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc } from 'firebase/firestore';
import { validate, formatReport } from './lib/validate-assets.mjs';

function loadEnv() {
  const out = {};
  for (const file of ['.env.local', '.env']) {
    try {
      for (const line of readFileSync(file, 'utf-8').split('\n')) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m && !(m[1] in out)) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    } catch { }
  }
  return out;
}

const env = loadEnv();
const APPLY = process.argv.includes('--apply');
const STRICT = process.argv.includes('--strict');
const FILE = process.argv.find(a => a.endsWith('.json'));

if (!FILE) {
  console.error('✖ 대상 JSON 파일을 지정하세요.');
  console.error('  예: node scripts/import-assets.mjs data/exported/elementary-mid.json');
  process.exit(1);
}

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});
const auth = getAuth(app);
const db = getFirestore(app);

async function main() {
  const payload = JSON.parse(readFileSync(FILE, 'utf-8'));
  const assets = payload.assets || payload;
  console.log(`대상 파일: ${FILE}${STRICT ? '  (엄격 모드)' : ''}\n`);

  const result = validate(assets, { strict: STRICT });
  console.log(formatReport(result));

  if (result.errors.length > 0) process.exit(1);

  if (!APPLY) {
    console.log('\n[검증만 수행했습니다 — 아무것도 변경하지 않았습니다]');
    console.log('실제로 반영하려면 --apply 를 붙여 다시 실행하세요.');
    process.exit(0);
  }

  const adminId = env.ADMIN_ID || 'admin';
  const adminPw = env.ADMIN_PW || process.env.ADMIN_PW;
  if (!adminPw) {
    console.error('✖ .env.local 에 ADMIN_ID / ADMIN_PW 를 설정하세요.');
    process.exit(1);
  }
  const email = adminId.includes('@') ? adminId : `${adminId}@gachi.in`;
  await signInWithEmailAndPassword(auth, email, adminPw);
  console.log(`\n✔ 관리자 로그인: ${email}`);

  let created = 0, updated = 0, unchanged = 0;
  for (const a of assets) {
    const ref = doc(db, 'assets', a.assetId);
    const before = await getDoc(ref);
    if (!before.exists()) {
      await setDoc(ref, a);
      created++;
      console.log(`  + 신규: ${a.title}`);
      continue;
    }
    // 내용이 같으면 건너뛴다 (불필요한 쓰기 방지)
    const prev = { ...before.data(), assetId: before.id };
    if (JSON.stringify(prev) === JSON.stringify(a)) { unchanged++; continue; }
    await setDoc(ref, a);
    updated++;
    console.log(`  ~ 수정: ${a.title}`);
  }

  console.log(`\n완료 — 신규 ${created}개 · 수정 ${updated}개 · 변경없음 ${unchanged}개`);
  process.exit(0);
}

main().catch(e => { console.error('실패:', e.message || e); process.exit(1); });

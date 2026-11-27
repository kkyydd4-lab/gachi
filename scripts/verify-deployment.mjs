#!/usr/bin/env node
// 배포된 서버 함수가 실제로 살아 있는지 확인한다.
//
//   node scripts/verify-deployment.mjs
//   node scripts/verify-deployment.mjs --url=https://gachi-ebon.vercel.app
//
// 검사 1 — 인증 없이 호출해서 함수가 떠 있는지 본다.
//   401  함수가 정상 기동했다 (인증에서 거절당한 것)
//   405  함수가 없다. SPA 로 넘어가 GET 만 받는 상태다 (배포 누락)
//   500  함수가 기동 중 죽었다 (대개 import 확장자 누락 →
//        node scripts/check-server-imports.mjs 참고)
//
// 검사 2 — 관리자로 로그인해 /api/assessment 를 호출한다.
//   executeAssessment 는 쓰기 전에 users/{uid} 를 먼저 읽고, 학생이 아니면
//   403 으로 끝낸다. 그래서 관리자 토큰으로 부르면 운영 데이터에 아무것도
//   남기지 않으면서 '서버가 Firestore 를 읽을 수 있는가' 만 확인할 수 있다.
//
//   403  FIREBASE_SERVICE_ACCOUNT_JSON 이 정상 동작한다
//   503  자격 증명이 없거나 잘못됐다 (진단이 시작되지 않는 상태)
//
// 비밀번호는 .env.local 의 ADMIN_ID / ADMIN_PW 에서 읽는다. audit-assets.mjs 와 같다.

import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, setDoc, deleteDoc } from 'firebase/firestore';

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
const BASE = (process.argv.find(a => a.startsWith('--url='))?.slice(6) ?? 'https://gachi-ebon.vercel.app').replace(/\/$/, '');
const ROUTES = ['assessment', 'gemini', 'consultation', 'short-response', 'assessment-authoring'];

let failed = false;

async function post(route, body, token) {
    const res = await fetch(`${BASE}/api/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    });
    return { status: res.status, text: (await res.text()).slice(0, 200) };
}

console.log(`대상: ${BASE}\n`);
console.log('── 검사 1: 함수가 떠 있는가 ──');
for (const route of ROUTES) {
    const { status, text } = await post(route, {});
    const verdict =
        status === 401 ? '✅ 기동함'
            : status === 405 ? '❌ 함수 없음 — 배포에 포함되지 않았다'
                : status === 500 ? '❌ 기동 중 죽음 — check-server-imports.mjs 를 돌려 볼 것'
                    : `⚠️ 예상 밖 (${text})`;
    if (status !== 401) failed = true;
    console.log(`  /api/${route.padEnd(21)} ${status}  ${verdict}`);
}

console.log('\n── 검사 2: 서버가 Firestore 를 읽을 수 있는가 ──');
const adminId = process.env.ADMIN_ID || env.ADMIN_ID || 'admin';
const adminPw = process.env.ADMIN_PW || env.ADMIN_PW;

if (!adminPw) {
    console.log('  건너뜀 — .env.local 에 ADMIN_ID / ADMIN_PW 가 없다.');
} else {
    const app = initializeApp({
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        appId: env.VITE_FIREBASE_APP_ID,
    });
    const auth = getAuth(app);
    const email = adminId.includes('@') ? adminId : `${adminId}@gachi.in`;
    let token;
    let uid;
    try {
        const cred = await signInWithEmailAndPassword(auth, email, adminPw);
        token = await cred.user.getIdToken();
        uid = cred.user.uid;
        console.log(`  관리자 로그인: ${email}`);
    } catch (e) {
        console.log(`  ❌ 로그인 실패 (${email}): ${e.code || e.message}`);
        failed = true;
    }

    if (token) {
        // 'start' 는 쓰기를 하지만, 그 전에 users/{uid} 를 읽고 관리자이므로 403 으로 끝난다.
        const requestId = `verify-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const { status, text } = await post('assessment', { action: 'start', requestId }, token);
        if (status === 403) {
            console.log(`  ✅ /api/assessment 403 — 서버가 Firestore 를 읽었다. 서비스 계정 정상.`);
            console.log(`     (${text})`);
        } else if (status === 503) {
            console.log(`  ❌ /api/assessment 503 — 서비스 계정 키가 없거나 잘못됐다. 진단이 시작되지 않는다.`);
            failed = true;
        } else {
            console.log(`  ⚠️ /api/assessment ${status} — 예상 밖: ${text}`);
            failed = true;
        }
    }

    // 검사 3 — 배포된 firestore.rules 가 새 것인가.
    //
    // test_sessions 는 두 규칙에서 갈린다.
    //   옛 규칙: allow create: if isSignedIn() && request.resource.data.userId == request.auth.uid
    //   새 규칙: allow write: if false
    // 그래서 관리자가 자기 userId 로 쓰기를 시도해 보면 구별된다.
    // 거부당하는 것이 정상이고, 그 경우 아무것도 남지 않는다.
    if (uid) {
        console.log('\n── 검사 3: 새 보안 규칙이 적용됐는가 ──');
        const probeRef = doc(getFirestore(app), 'test_sessions', `verify-rules-${Date.now()}`);
        try {
            await setDoc(probeRef, { userId: uid });
            console.log('  ❌ test_sessions 쓰기가 통과했다 — 아직 옛 규칙이다.');
            console.log('     Firebase 콘솔에서 firestore.rules 를 게시할 것.');
            failed = true;
            try {
                await deleteDoc(probeRef); // 옛 규칙에서는 관리자가 지울 수 있다
                console.log('     (검사로 생긴 문서는 지웠다)');
            } catch {
                console.log(`     ⚠️ 검사로 생긴 문서가 남았다: ${probeRef.path}`);
            }
        } catch (e) {
            if (String(e.code) === 'permission-denied') {
                console.log('  ✅ test_sessions 쓰기가 차단됐다 — 새 규칙이 적용됐다.');
            } else {
                console.log(`  ⚠️ 예상 밖 오류: ${e.code || e.message}`);
                failed = true;
            }
        }
    }
}

console.log(`\n${failed ? '❌ 문제가 있다.' : '✅ 모두 정상.'}`);
process.exit(failed ? 1 : 0);

// 초안 JSON 파일을 검사한다. Firebase 접속 없이 파일만 본다.
//
// 사용법:
//   node scripts/check-assets.mjs data/exported/elementary-mid.json
//   node scripts/check-assets.mjs data/exported/*.json
//   node scripts/check-assets.mjs <파일> --strict     새 차시 기준으로 빡세게
//
// --strict 는 문장 길이·지문 분량·심화 문항 유무까지 심각으로 본다.
// 새로 만드는 차시는 반드시 --strict 로 통과시킨다.
// 기본 모드는 형식 오류만 잡으므로, 아직 손보지 못한 기존 문항도 통과한다.
//
// 업로드 직전 검증은 import-assets.mjs 가 같은 규칙으로 다시 한다.
import { readFileSync } from 'node:fs';
import { validate, formatReport } from './lib/validate-assets.mjs';

const strict = process.argv.includes('--strict');
const files = process.argv.slice(2).filter(a => a.endsWith('.json'));
if (files.length === 0) {
  console.error('✖ 검사할 JSON 파일을 지정하세요.');
  console.error('  예: node scripts/check-assets.mjs data/exported/elementary-mid.json');
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  const payload = JSON.parse(readFileSync(file, 'utf-8'));
  const assets = payload.assets || payload;
  console.log(`\n━━ ${file}${strict ? '  (엄격 모드)' : ''}`);
  const result = validate(assets, { strict });
  console.log(formatReport(result));
  if (result.errors.length) failed++;
}

console.log('');
process.exit(failed > 0 ? 1 : 0);

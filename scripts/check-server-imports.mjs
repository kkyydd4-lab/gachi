#!/usr/bin/env node
// 서버 함수(api/)의 상대 import 에 확장자가 빠졌는지 검사한다.
//
// 왜 필요한가:
//   Vercel 함수는 Node ESM 으로 실행된다. ESM 은 확장자 없는 상대 경로를
//   해석하지 못하므로 ERR_MODULE_NOT_FOUND 로 죽는다. 그런데 루트 tsconfig 는
//   브라우저 번들러 기준(moduleResolution: bundler)이라 이를 통과시킨다.
//   결과적으로 `npx tsc -b` 도 `npm run build` 도 멀쩡한데, 배포하면 그 함수만
//   500 FUNCTION_INVOCATION_FAILED 로 응답한다.
//   (실제로 /api/assessment-authoring 이 이 이유로 죽었다.)
//
//   `import type { ... }` 처럼 컴파일 때 지워지는 import 는 확장자가 없어도
//   실제로는 문제가 없지만, 구분해서 관리하기 어려우므로 전부 붙이도록 한다.
//
// tsconfig.api.json 은 NodeNext 해석으로 같은 코드를 다시 읽는다.
// 그중 TS2835(확장자 누락)만 본다. 다른 오류는 firebase-admin 이 NodeNext 에서
// 다른 타입 진입점을 쓰기 때문에 생기는 것이라 여기서는 판단하지 않는다.
// 타입 검사의 기준은 루트 `npx tsc -b` 이다.
//
//   node scripts/check-server-imports.mjs

import { spawnSync } from 'node:child_process';

const run = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['tsc', '-p', 'tsconfig.api.json', '--pretty', 'false'],
    { encoding: 'utf8', shell: process.platform === 'win32' }
);

const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
const missing = output.split('\n').filter(line => line.includes('TS2835'));

if (missing.length === 0) {
    console.log('✅ 서버 함수의 상대 import 에 확장자가 모두 붙어 있다.');
    process.exit(0);
}

console.error(`❌ 확장자 없는 상대 import ${missing.length}건 — 배포하면 해당 함수가 500 으로 죽는다.\n`);
for (const line of missing) {
    const where = line.split(': error')[0];
    const suggestion = line.match(/Did you mean '([^']+)'/)?.[1];
    console.error(`  ${where}${suggestion ? `  →  '${suggestion}' 로 고칠 것` : ''}`);
}
process.exit(1);

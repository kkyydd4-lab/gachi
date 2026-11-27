#!/usr/bin/env node
// 지문을 가린 채 문항만 뽑아낸다.
//
// 용도: docs/question-types.md 의 '절대 규칙 1' 검사.
//   지문 없이 문항·선택지만 보고 답이 맞으면 그 문항은 문해력을 재지 못한다.
//
// 정답은 기본적으로 출력하지 않는다. 먼저 풀고 나서 --key 로 정답을 확인할 것.
// (정답을 같이 보면 검사가 성립하지 않는다.)
//
//   node scripts/blind-dump.mjs elementary-mid
//   node scripts/blind-dump.mjs elementary-mid --asset=897624a4
//   node scripts/blind-dump.mjs elementary-mid --from=4 --count=3
//   node scripts/blind-dump.mjs elementary-mid --from=4 --count=3 --key

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file) {
    console.error('사용법: node scripts/blind-dump.mjs <elementary-low|elementary-mid|elementary-high|middle> [옵션]');
    process.exit(1);
}

const opt = name => {
    const hit = args.find(a => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
};
const flag = name => args.includes(`--${name}`);

const target = path.resolve('data/exported', `${file.replace(/\.json$/, '')}.json`);
if (!fs.existsSync(target)) {
    console.error(`파일이 없다: ${target}`);
    process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
let assets = raw.assets ?? [];

const assetFilter = opt('asset');
if (assetFilter) assets = assets.filter(a => a.assetId.startsWith(assetFilter));

const from = Number(opt('from') ?? 0);
const count = Number(opt('count') ?? Number.POSITIVE_INFINITY);
assets = assets.slice(from, from + count);

const showKey = flag('key');

let total = 0;
const key = [];

for (const asset of assets) {
    console.log(`\n${'='.repeat(70)}`);
    console.log(`자료 ${asset.assetId.slice(0, 8)} | ${asset.title}`);
    console.log(`영역 ${asset.subject ?? '-'} | ${(asset.questions ?? []).length}문항`);
    console.log('='.repeat(70));

    for (const q of asset.questions ?? []) {
        total += 1;
        console.log(`\n[${asset.assetId.slice(0, 8)}#${q.id}] (${q.category ?? '-'})`);
        console.log(`Q. ${q.question}`);
        // <보기> 상자는 지문이 아니므로 문항의 일부로 함께 보여준다.
        if (q.context?.content) {
            console.log(`   <보기>`);
            for (const line of String(q.context.content).split('\n')) console.log(`   | ${line}`);
        }
        (q.options ?? []).forEach((o, i) => console.log(`   ${i + 1}) ${o}`));
        key.push(`${asset.assetId.slice(0, 8)}#${q.id} = ${q.answer}`);
    }
}

console.log(`\n${'-'.repeat(70)}`);
console.log(`문항 ${total}개 (자료 ${assets.length}건)`);

if (showKey) {
    console.log('\n--- 정답 ---');
    console.log(key.join('\n'));
} else {
    console.log('먼저 지문 없이 풀어 볼 것. 정답 확인은 --key 를 붙인다.');
}

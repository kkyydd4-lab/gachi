#!/usr/bin/env node
// 지문과 문항을 함께 펼쳐 본다. 문항을 고칠 때 쓴다.
//
// blind-dump.mjs 가 '지문을 가리고' 보는 도구라면, 이것은 그 반대로
// 지문·문항·정답·해설을 한자리에 놓고 근거가 실제로 지문에 있는지 보는 도구다.
//
//   node scripts/show-asset.mjs elementary-mid 5053e251
//   node scripts/show-asset.mjs elementary-mid 5053e251 9749bef5 31707975 fafb22cc
//   node scripts/show-asset.mjs elementary-mid --all

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const name = args[0];
if (!name) {
    console.error('사용법: node scripts/show-asset.mjs <파일명> <지문id앞자리...> | --all');
    process.exit(1);
}

const file = path.resolve('data/exported', `${name.replace(/\.json$/, '')}.json`);
if (!fs.existsSync(file)) {
    console.error(`파일이 없다: ${file}`);
    process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const wanted = args.slice(1).filter(a => !a.startsWith('--'));
const all = args.includes('--all');

const assets = all ? raw.assets : raw.assets.filter(a => wanted.some(w => a.assetId.startsWith(w)));
if (!assets.length) {
    console.error('해당하는 지문이 없다.');
    process.exit(1);
}

for (const a of assets) {
    console.log(`\n${'█'.repeat(74)}`);
    console.log(`${a.assetId.slice(0, 8)} | ${a.title}`);
    console.log(`영역 ${a.subject ?? '-'} | ${a.status} | 지문 ${a.content.length}자 | ${(a.questions ?? []).length}문항`);
    console.log('█'.repeat(74));
    console.log(`\n--- 지문 ---\n${a.content}\n`);

    for (const q of a.questions ?? []) {
        console.log(`${'─'.repeat(74)}`);
        console.log(`#${q.id} [${q.category}]${q.type ? ` (${q.type})` : ''}`);
        console.log(`Q. ${q.question}`);
        if (q.context?.content) {
            console.log('   <보기>');
            for (const line of String(q.context.content).split('\n')) console.log(`   | ${line}`);
        }
        (q.options ?? []).forEach((o, i) => {
            const mark = q.answer === i + 1 ? '★' : ' ';
            console.log(` ${mark}${i + 1}) ${o}`);
        });
        if (q.rationale) console.log(`   해설: ${q.rationale}`);
        if (q.evidenceQuotes?.length) console.log(`   인용: ${q.evidenceQuotes.join(' / ')}`);
    }
}

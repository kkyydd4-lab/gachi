#!/usr/bin/env node
// 발문(question)에 들어간 지문용 마크업을 걷어낸다.
//
// 왜 필요한가:
//   `[밑줄:...]`, `[문장밑줄:...]`, `[빈칸]` 은 지문(content)에 표시를 넣으라는
//   기호다. 그런데 발문에도 섞여 들어가 있어서 학생 화면과 인쇄물에 기호가
//   그대로 노출된다.
//     화면: 밑줄 친 ㉠밑줄:꼼꼼하게와 의미가 가장 가까운 것은?
//     인쇄: 밑줄 친 ㉠[밑줄:꼼꼼하게]와 의미가 가장 가까운 것은?
//
//   기호와 함께 낱말까지 지우면 표시만 남는다.
//     → 밑줄 친 ㉠과 의미가 가장 가까운 것은?
//
//   이러면 학생이 지문에서 ㉠이 무엇인지 찾아봐야 한다. 화면 오류가 고쳐지는
//   동시에, docs/question-types.md 의 '절대 규칙 1'(발문이 낱말을 밝혀 버리면
//   지문을 볼 필요가 없다)도 함께 해결된다.
//
// 조사: ㉠(기역)·㉡(니은)·㉢(디귿)… 은 받침으로 끝나므로 과/은/이/을/으로 를 쓴다.
//   낱말을 지우고 나면 앞말이 바뀌므로 조사도 함께 고쳐야 한다.
//   (예: '㉠[밑줄:꼼꼼하게]와' → '㉠과')
//
//   node scripts/strip-question-markup.mjs <파일명>          무엇이 바뀌는지만 출력
//   node scripts/strip-question-markup.mjs <파일명> --apply  실제로 파일을 고침

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const name = args.find(a => !a.startsWith('--'));
const APPLY = args.includes('--apply');

if (!name) {
    console.error('사용법: node scripts/strip-question-markup.mjs <elementary-low|elementary-mid|elementary-high|middle> [--apply]');
    process.exit(1);
}

const file = path.resolve('data/exported', `${name.replace(/\.json$/, '')}.json`);
if (!fs.existsSync(file)) {
    console.error(`파일이 없다: ${file}`);
    process.exit(1);
}

const MARKUP = /([㉠-㉯])?\[(?:밑줄|문장밑줄):[^\]]*\]/g;
const BLANK_WITH_MARKER = /([㉠-㉯])\[빈칸\]/g;
const BLANK = /\[빈칸\]/g;

// 마크업 대신 따옴표로 낱말을 적어 둔 경우도 같은 문제다.
//   밑줄 친 ㉠'전달하는'과 문맥상 의미가 가장 가까운 것은?
// ⚠️ 반드시 마커 바로 뒤만 지울 것. 발문에는 지문이 정의한 개념을 따옴표로
//    가리키는 경우가 있는데("이 글에서 설명하는 '시간적 배경'에 대한…"),
//    그것까지 지우면 무엇을 묻는지 알 수 없게 된다.
const QUOTED_AFTER_MARKER = /([㉠-㉯])\s*['"‘’“”][^'"‘’“”]{1,30}['"‘’“”]/g;

/** 받침으로 끝나는 마커(㉠~㉭) 뒤의 조사를 바로잡는다. */
const PARTICLES = [
    [/([㉠-㉭])와(?![가-힣])/g, '$1과'],
    [/([㉠-㉭])를(?![가-힣])/g, '$1을'],
    [/([㉠-㉭])가(?![가-힣])/g, '$1이'],
    [/([㉠-㉭])는(?![가-힣])/g, '$1은'],
    [/([㉠-㉭])로(?![가-힣])/g, '$1으로'],
    [/([㉠-㉭])라는/g, '$1이라는'],
];

function strip(stem) {
    let out = stem
        .replace(MARKUP, (_m, marker) => marker ?? '')
        .replace(BLANK_WITH_MARKER, '$1')
        .replace(BLANK, '빈칸')
        .replace(QUOTED_AFTER_MARKER, '$1');
    for (const [re, to] of PARTICLES) out = out.replace(re, to);
    // ⚠️ 공백을 정리하지 말 것.
    //    빈칸은 '(   ㉮   )' 처럼 괄호 안 공백으로 자리를 만든다. 공백을 줄이면
    //    그 표기가 깨진다. 마크업은 마커에 바로 붙어 있어 지워도 공백이 생기지 않으므로
    //    애초에 정리할 필요가 없다.
    return out;
}

const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
let changed = 0;
const review = [];

for (const asset of raw.assets ?? []) {
    for (const q of asset.questions ?? []) {
        if (typeof q.question !== 'string') continue;
        const next = strip(q.question);
        if (next === q.question) continue;

        // 발문이 가리키는 마커가 지문에 실제로 있는지 확인한다.
        // 없으면 학생이 찾을 수 없으므로 건드리지 않고 사람이 보게 남긴다.
        const markers = [...q.question.matchAll(/([㉠-㉯])\[/g)].map(m => m[1]);
        const absent = markers.filter(m => !String(asset.content ?? '').includes(m));
        if (absent.length) {
            review.push({ asset, q, kind: 'SKIP', note: `지문에 ${absent.join(',')} 없음` });
            continue;
        }

        review.push({ asset, q, kind: 'FIX', before: q.question, after: next });
        q.question = next;
        changed += 1;
    }
}

for (const r of review) {
    if (r.kind === 'SKIP') {
        console.log(`\n⚠ 건너뜀 (${r.note})  [${r.asset.title}]`);
        console.log(`   ${r.q.question}`);
        continue;
    }
    console.log(`\n[${r.asset.title}] #${r.q.id} (${r.q.category})`);
    console.log(`  전 ${r.before}`);
    console.log(`  후 ${r.after}`);
}

console.log(`\n${'-'.repeat(70)}`);
console.log(`고칠 문항 ${changed}개 / 건너뛴 문항 ${review.filter(r => r.kind === 'SKIP').length}개`);

if (APPLY) {
    fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
    console.log(`✔ ${file} 에 반영했다. 업로드: node scripts/import-assets.mjs data/exported/${name}.json --apply`);
} else {
    console.log('확인만 했다. 실제로 고치려면 --apply 를 붙인다.');
}

// 지문·문항 검증 규칙 (의존성 없음 — 어디서든 그냥 돌아간다)
//
// import-assets.mjs 가 업로드 전에 이걸 부르고,
// check-assets.mjs 로 초안 파일만 따로 검사할 수도 있다.
//
// errors  = 하나라도 있으면 업로드 불가
// warns   = 올릴 수는 있지만 눈으로 확인해야 하는 것

export const VALID_CATEGORIES = ['어휘력', '사실적 이해', '추론적 이해', '구조적 이해', '비판적 이해'];
export const VALID_GRADES = ['초등 저학년', '초등 중학년', '초등 고학년', '중등'];
export const VALID_STATUS = ['CANDIDATE', 'APPROVED', 'REJECTED'];
export const VALID_LEVELS = ['기초', '표준', '심화'];
export const VALID_ERROR_CODES = ['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07'];

// 학년군별 지문 규격 (data/curriculum.ts 와 같은 값)
//
// 세는 방식:
//   지문 분량(minChars/maxChars) = 공백 포함. 원고지 칸 수와 같은 감각.
//   문장 길이(maxSentence/avgSentence) = 공백 제외. 아이가 실제로 읽는 글자 수.
export const GRADE_SPEC = {
  '초등 저학년': { minChars: 250, maxChars: 320, maxSentence: 20, avgSentence: [10, 15] },
  '초등 중학년': { minChars: 400, maxChars: 520, maxSentence: 30, avgSentence: [15, 25] },
  '초등 고학년': { minChars: 600, maxChars: 820, maxSentence: 40, avgSentence: [20, 30] },
  '중등': { minChars: 900, maxChars: 1250, maxSentence: 50, avgSentence: [25, 35] },
};

/** 마크업을 걷어낸 순수 지문 — 글자수·문장 길이는 학생이 보는 글 기준으로 센다 */
export function plainText(content) {
  return String(content || '')
    .replace(/[㉠-㉭]\[(?:밑줄|문장밑줄):([^\]]*)\]/g, '$1')  // ㉠[밑줄:솔솔] → 솔솔
    .replace(/[㉠-㉭]/g, '')
    .replace(/\[빈칸\]/g, '○○');
}

export function splitSentences(text) {
  return text
    .split('\n').join(' ')
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * 한 파일(또는 지문 배열) 전체를 검사한다.
 *
 * opts.strict = true  새로 만드는 차시에 쓴다. 문장 길이·지문 분량·심화 문항 유무까지
 *                     심각으로 올려서, 기준을 벗어난 문항이 아예 올라가지 못하게 한다.
 * opts.strict = false 기본값. 형식 오류만 막는다. 기존 439문항처럼 아직 손보지 못한
 *                     데이터도 다시 올릴 수 있어야 하므로 이쪽이 기본이다.
 */
export function validate(assets, opts = {}) {
  const strict = opts.strict === true;
  const errors = [], warns = [];
  // 엄격 모드에서만 심각으로 올라가는 항목
  const soft = (msg) => (strict ? errors : warns).push(msg);
  const seenIds = new Set();
  const seenQuestions = new Map();   // 발문 → 몇 번 나왔나
  const answerTally = [0, 0, 0, 0, 0];
  const levelTally = { 기초: 0, 표준: 0, 심화: 0, 미지정: 0 };
  const categoryTally = {};
  let totalQuestions = 0;

  for (const a of assets) {
    const at = `[${a.title || '(제목없음)'}]`;

    if (!a.assetId) errors.push(`${at} assetId 없음`);
    else if (seenIds.has(a.assetId)) errors.push(`${at} assetId 중복: ${a.assetId}`);
    else seenIds.add(a.assetId);

    if (!VALID_GRADES.includes(a.gradeGroup)) errors.push(`${at} gradeGroup 잘못됨: "${a.gradeGroup}"`);
    if (a.status && !VALID_STATUS.includes(a.status)) errors.push(`${at} status 잘못됨: "${a.status}"`);
    if (!a.content || !String(a.content).trim()) errors.push(`${at} 지문 본문 비어 있음`);
    if (/<\/?(u|b|i|strong|em|span|div|br)\b/i.test(a.content || '')) errors.push(`${at} 지문에 HTML 태그 포함`);

    // 마커가 [밑줄:...] 짝 없이 단독으로 쓰였는지 (빈칸 괄호 표기는 정상으로 인정)
    const lone = (a.content || '')
      .replace(/\(\s{2}[㉠-㉯]\s{2}\)/g, '')
      .match(/[㉠-㉭](?!\s*\[)/g);
    if (lone) warns.push(`${at} 표식 마커 ${lone.length}개가 짝 없이 사용됨`);

    // 밑줄 대상이 지문에 실제로 있는지
    for (const m of String(a.content || '').matchAll(/[㉠-㉭]\[(?:밑줄|문장밑줄):([^\]]*)\]/g)) {
      if (!m[1].trim()) errors.push(`${at} 밑줄 대상이 비어 있음`);
    }

    // --- 지문 분량·문장 길이 ---
    const spec = GRADE_SPEC[a.gradeGroup];
    if (spec && a.content) {
      const plain = plainText(a.content);
      const chars = plain.replace(/\n/g, '').length;
      if (chars < spec.minChars) soft(`${at} 지문이 짧음 ${chars}자 (${spec.minChars}자 이상)`);
      else if (chars > spec.maxChars) soft(`${at} 지문이 김 ${chars}자 (${spec.maxChars}자 이하 권장)`);

      const sents = splitSentences(plain);
      const sLen = (s) => s.replace(/\s/g, '').length;   // 문장 길이는 공백 제외
      const over = sents.filter(s => sLen(s) > spec.maxSentence);
      if (over.length) {
        soft(`${at} 최대 문장 길이 ${spec.maxSentence}자 초과 ${over.length}개 — 가장 긴 것 ${Math.max(...over.map(sLen))}자: "${over[0].slice(0, 34)}…"`);
      }
      if (sents.length) {
        const avg = sents.reduce((s, x) => s + sLen(x), 0) / sents.length;
        const [lo, hi] = spec.avgSentence;
        if (avg < lo || avg > hi) warns.push(`${at} 평균 문장 길이 ${avg.toFixed(1)}자 (권장 ${lo}~${hi}자)`);
      }
    }

    const qs = Array.isArray(a.questions) ? a.questions : [];
    if (qs.length === 0) errors.push(`${at} 문항 없음`);

    qs.forEach((q, i) => {
      const qt = `${at} Q${i + 1}`;
      const opts = Array.isArray(q.options) ? q.options : [];
      totalQuestions++;

      if (!q.question || !String(q.question).trim()) errors.push(`${qt} 문제 본문 비어 있음`);

      // 발문이 낱말을 밝혀 버리면 지문을 볼 필요가 없어진다
      // (docs/question-types.md 의 '절대 규칙 1').
      //   ✖ 밑줄 친 ㉠[밑줄:꼼꼼하게]와 의미가 가장 가까운 것은?
      //   ✖ 밑줄 친 ㉠'전달하는'과 문맥상 의미가 가장 가까운 것은?
      //   ✔ 밑줄 친 ㉠과 의미가 가장 가까운 것은?
      // 고치는 법: node scripts/strip-question-markup.mjs <파일명> --apply
      const stem = String(q.question || '');
      if (/\[(?:밑줄|문장밑줄)[:\]]|\[빈칸\]/.test(stem))
        errors.push(`${qt} 발문에 지문용 마크업이 들어 있음 — 화면·인쇄물에 그대로 노출된다`);
      // 마커 바로 뒤의 따옴표만 본다. 지문이 정의한 개념을 가리키는 따옴표
      // ("이 글에서 설명하는 '시간적 배경'…")는 정상이므로 건드리지 않는다.
      if (/[㉠-㉯]\s*['"‘’“”][^'"‘’“”]{1,30}['"‘’“”]/.test(stem))
        warns.push(`${qt} 발문이 밑줄 친 낱말을 그대로 적어 둠 — 지문을 보지 않아도 풀린다`);
      if (opts.length !== 5) errors.push(`${qt} 선택지가 ${opts.length}개 (5개여야 함)`);
      if (opts.some(o => !o || !String(o).trim())) errors.push(`${qt} 빈 선택지 포함`);
      if (new Set(opts.map(o => String(o).trim())).size !== opts.length) errors.push(`${qt} 중복 선택지`);

      const ans = Number(q.answer);
      if (!Number.isInteger(ans) || ans < 1 || ans > opts.length)
        errors.push(`${qt} 정답 번호 이상 (answer=${q.answer}, 선택지 ${opts.length}개)`);
      else answerTally[ans - 1]++;

      if (!VALID_CATEGORIES.includes(q.category)) errors.push(`${qt} 역량 이름 잘못됨: "${q.category}"`);
      else categoryTally[q.category] = (categoryTally[q.category] || 0) + 1;

      if (!q.rationale || !String(q.rationale).trim()) warns.push(`${qt} 해설 없음`);
      if (q.context && !String(q.context.content || '').trim()) errors.push(`${qt} 보기 상자가 비어 있음`);

      // --- 문항 난도 ---
      if (q.level === undefined) levelTally.미지정++;
      else if (!VALID_LEVELS.includes(q.level)) errors.push(`${qt} level 잘못됨: "${q.level}"`);
      else levelTally[q.level]++;

      // --- 오답 진단 코드 ---
      if (q.errorCodes !== undefined) {
        const ec = q.errorCodes;
        if (!Array.isArray(ec)) {
          errors.push(`${qt} errorCodes 가 배열이 아님`);
        } else if (ec.length !== opts.length) {
          errors.push(`${qt} errorCodes 개수 ${ec.length} ≠ 선택지 ${opts.length}`);
        } else {
          const nullAt = ec.map((c, idx) => (c === null ? idx + 1 : null)).filter(Boolean);
          if (nullAt.length !== 1) errors.push(`${qt} errorCodes 의 null 이 ${nullAt.length}개 (정답 자리 1개여야 함)`);
          else if (nullAt[0] !== ans) errors.push(`${qt} errorCodes 의 null 위치(${nullAt[0]})가 정답(${ans})과 다름`);
          ec.forEach((c, idx) => {
            if (c !== null && !VALID_ERROR_CODES.includes(c)) errors.push(`${qt} 선택지 ${idx + 1} 진단 코드 잘못됨: "${c}"`);
          });
        }
      }

      // --- 선택지 길이 균형 (정답만 길면 읽지 않아도 찍힌다) ---
      if (opts.length === 5 && Number.isInteger(ans) && ans >= 1 && ans <= 5) {
        const lens = opts.map(o => String(o).length);
        const answerLen = lens[ans - 1];
        const others = lens.filter((_, idx) => idx !== ans - 1);
        const othersAvg = others.reduce((s, x) => s + x, 0) / others.length;
        if (answerLen > othersAvg * 1.5 && answerLen - othersAvg >= 6)
          warns.push(`${qt} 정답만 유독 김 (정답 ${answerLen}자 / 나머지 평균 ${othersAvg.toFixed(0)}자)`);
        // 기호형 선택지(가/나/다, 가와 나 …)는 길이가 짧아 편차를 따질 대상이 아니다
        const spread = Math.max(...lens) / Math.max(1, Math.min(...lens));
        if (Math.max(...lens) > 8 && spread > 2.5)
          warns.push(`${qt} 선택지 길이 편차 큼 (${Math.min(...lens)}~${Math.max(...lens)}자)`);
      }

      // --- 발문 중복 ---
      const key = String(q.question || '').trim();
      if (key) seenQuestions.set(key, (seenQuestions.get(key) || 0) + 1);
    });
  }

  // --- 파일 전체 통계 기반 경고 ---
  const dupes = [...seenQuestions.entries()].filter(([, n]) => n > 1);
  for (const [text, n] of dupes.slice(0, 10)) {
    warns.push(`발문이 ${n}번 반복됨: "${text.slice(0, 40)}…"`);
  }
  if (dupes.length > 10) warns.push(`... 반복 발문 ${dupes.length - 10}종 더 있음`);

  if (totalQuestions >= 10) {
    // 정답 번호 쏠림 — 어느 번호든 8% 미만이거나 35% 초과면 찍기가 통한다
    answerTally.forEach((n, idx) => {
      const pct = (n / totalQuestions) * 100;
      if (pct < 8) warns.push(`정답 ${idx + 1}번이 ${n}개(${pct.toFixed(0)}%) — 너무 적음. 20%가 목표`);
      else if (pct > 35) warns.push(`정답 ${idx + 1}번이 ${n}개(${pct.toFixed(0)}%) — 너무 많음. 20%가 목표`);
    });

    // 난도 분포 — 심화가 없으면 상위권이 갈리지 않는다
    const graded = levelTally.기초 + levelTally.표준 + levelTally.심화;
    if (graded > 0) {
      const hardPct = (levelTally.심화 / graded) * 100;
      if (levelTally.심화 === 0) soft(`심화 문항이 하나도 없음 — 상위권을 구별할 수 없다`);
      else if (hardPct < 15) soft(`심화 문항이 ${levelTally.심화}개(${hardPct.toFixed(0)}%) — 25% 권장`);
      if (levelTally.기초 === 0) warns.push(`기초 문항이 없음 — 하위권이 전부 0점에 몰린다`);
    }
    if (levelTally.미지정 > 0) soft(`level 이 없는 문항 ${levelTally.미지정}개`);
  }

  return {
    errors,
    warns,
    stats: { totalAssets: assets.length, totalQuestions, answerTally, levelTally, categoryTally },
  };
}

/** 검사 결과를 사람이 읽는 형태로 */
export function formatReport(result, { showStats = true } = {}) {
  const { errors, warns, stats } = result;
  const lines = [];

  if (showStats) {
    lines.push(`지문 ${stats.totalAssets}개 · 문항 ${stats.totalQuestions}개`);
    if (stats.totalQuestions) {
      lines.push('  정답 번호: ' + stats.answerTally
        .map((n, i) => `${i + 1}번 ${n}(${Math.round((n / stats.totalQuestions) * 100)}%)`).join(' · '));
      const lt = stats.levelTally;
      lines.push(`  난도: 기초 ${lt.기초} · 표준 ${lt.표준} · 심화 ${lt.심화}` + (lt.미지정 ? ` · 미지정 ${lt.미지정}` : ''));
      lines.push('  역량: ' + Object.entries(stats.categoryTally).map(([c, n]) => `${c} ${n}`).join(' · '));
    }
    lines.push('');
  }

  if (errors.length) {
    lines.push(`🔴 심각 ${errors.length}건 — 업로드할 수 없습니다.`);
    errors.slice(0, 40).forEach(e => lines.push('  · ' + e));
    if (errors.length > 40) lines.push(`  ... 외 ${errors.length - 40}건`);
  } else {
    lines.push('✔ 심각 오류 없음');
  }

  if (warns.length) {
    lines.push('');
    lines.push(`🟡 경고 ${warns.length}건 (업로드는 가능)`);
    warns.slice(0, 25).forEach(w => lines.push('  · ' + w));
    if (warns.length > 25) lines.push(`  ... 외 ${warns.length - 25}건`);
  }

  return lines.join('\n');
}

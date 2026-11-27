import {
    Question, BandLevel, DomainResult, ErrorPatternItem, ErrorCode, WrongAnswerRecord,
} from '../types/domain.js';
import {
    DOMAIN_OF_CATEGORY, REPORT_DOMAINS, MIN_ITEMS_FOR_BAND, ERROR_PATTERN_THRESHOLD,
} from '../data/errorCodes.js';

/**
 * 채점 결과를 리포트가 쓸 모양으로 정리한다.
 *
 * 이 파일은 화면을 모른다 — 순수 계산만 한다. 그래서 테스트하기 쉽고,
 * 진단 화면과 교사 화면이 같은 값을 보게 된다.
 */

// --- 4수준 절대평가 ---
//
// 절단점은 앙고프 표준설정으로 확정할 예정이며 지금 값은 잠정치다.
// 현재 리포트는 밴드를 표시하지 않는다. 표본·표준설정·해석 근거를 검토한 후 사용 여부를 정한다.
export const BAND_CUTS: { min: number; band: BandLevel }[] = [
    { min: 85, band: 4 },
    { min: 70, band: 3 },
    { min: 50, band: 2 },
    { min: 0, band: 1 },
];

export const BAND_INFO: Record<BandLevel, { name: string; parentText: string; color: string }> = {
    4: {
        name: '정답률 85% 이상',
        parentText: '이번에 출제된 문항에서 정답률이 85% 이상입니다.',
        color: 'primary',
    },
    3: {
        name: '정답률 70~84%',
        parentText: '이번에 출제된 문항에서 정답률이 70% 이상 85% 미만입니다.',
        color: 'secondary',
    },
    2: {
        name: '정답률 50~69%',
        parentText: '이번에 출제된 문항에서 정답률이 50% 이상 70% 미만입니다.',
        color: 'amber',
    },
    1: {
        name: '정답률 50% 미만',
        parentText: '이번에 출제된 문항에서 정답률이 50% 미만입니다.',
        color: 'gray',
    },
};

/** 문항이 너무 적으면 밴드를 내지 않는다 — 한 문항의 진폭이 실력 변화처럼 보이기 때문이다 */
export const bandOf = (correct: number, total: number): BandLevel | null => {
    if (total < MIN_ITEMS_FOR_BAND) return null;
    const rate = (correct / total) * 100;
    return (BAND_CUTS.find(c => rate >= c.min) || BAND_CUTS[BAND_CUTS.length - 1]).band;
};

/** 종합에도 최소 문항 수를 적용한다. 문항 수는 타당성 검증을 대신하지 않는다. */
export const overallBandOf = bandOf;

/** 5역량 문항을 리포트의 4대 영역으로 묶어 밴드까지 매긴다 */
export const buildDomainResults = (
    questions: Question[],
    answers: Record<number, number>,
): DomainResult[] => {
    const tally: Record<string, { correct: number; total: number }> = {};
    for (const d of REPORT_DOMAINS) tally[d] = { correct: 0, total: 0 };

    for (const q of questions) {
        const domain = DOMAIN_OF_CATEGORY[q.category];
        if (!domain) continue;
        tally[domain].total++;
        if (answers[q.id] === q.answer) tally[domain].correct++;
    }

    return REPORT_DOMAINS
        .filter(d => tally[d].total > 0)
        .map(d => ({
            domain: d,
            correct: tally[d].correct,
            total: tally[d].total,
            band: bandOf(tally[d].correct, tally[d].total),
        }));
};

/** 학생이 고른 오답에 붙어 있던 진단 코드 */
export const errorCodeOf = (q: Question, chosen: number | undefined): ErrorCode | undefined => {
    if (!chosen || chosen === q.answer) return undefined;
    const codes = q.errorCodes;
    if (!Array.isArray(codes)) return undefined;
    return codes[chosen - 1] || undefined;
};

/** 리포트에 한 번에 올리는 주요 패턴의 최대 개수 */
export const MAX_MAIN_PATTERNS = 2;

/**
 * 선택지에 연결된 확인 항목을 집계한다. 실제 오답 이유는 이 집계로 확정할 수 없다.
 *
 * 주요 패턴 판정에 고정 횟수만 쓰면 안 된다. 많이 틀린 학생은 모든 코드가 3회를 넘겨
 * 전부 '주요 패턴'이 되고, 그러면 무엇을 먼저 잡아야 하는지가 사라진다.
 * 그래서 절대 횟수와 전체 오답 대비 비중을 함께 보고, 위에서 두 개까지만 올린다.
 */
export const buildErrorPattern = (
    questions: Question[],
    answers: Record<number, number>,
): ErrorPatternItem[] => {
    const counts: Partial<Record<ErrorCode, number>> = {};
    for (const q of questions) {
        const code = errorCodeOf(q, answers[q.id]);
        if (code) counts[code] = (counts[code] || 0) + 1;
    }

    const items = (Object.entries(counts) as [ErrorCode, number][])
        .map(([code, count]) => ({ code, count, isMain: false }))
        .sort((a, b) => b.count - a.count);

    const totalErrors = items.reduce((sum, i) => sum + i.count, 0);
    // 확인 우선순위용 임시 집계 규칙이며, 습관 판정 기준이 아니다.
    const cut = Math.max(ERROR_PATTERN_THRESHOLD, Math.ceil(totalErrors * 0.25));

    let promoted = 0;
    for (const item of items) {
        if (promoted >= MAX_MAIN_PATTERNS) break;
        if (item.count < cut) break;   // 내림차순이므로 여기서 멈춰도 된다
        item.isMain = true;
        promoted++;
    }
    return items;
};

/** 오답 기록에 진단 코드를 함께 남긴다 — 교사가 오답 해설을 볼 때 쓴다 */
export const attachErrorCodes = (
    records: WrongAnswerRecord[],
    questions: Question[],
    answers: Record<number, number>,
): WrongAnswerRecord[] => {
    const byId = new Map(questions.map(q => [q.id, q]));
    return records.map(r => {
        const q = byId.get(r.questionId);
        const code = q ? errorCodeOf(q, answers[q.id]) : undefined;
        return code ? { ...r, errorCode: code } : r;
    });
};

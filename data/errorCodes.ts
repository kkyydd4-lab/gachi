import { ErrorCode, GradeGroupType } from '../types/domain.js';

/**
 * 오답 진단 코드 7종.
 *
 * 모든 오답 선택지에 코드 하나가 붙는다(`Question.errorCodes`).
 * 선택지에 붙인 코드로 확인할 질문을 제안한다. 실제 오답 원인은 풀이 설명으로 확인한다.
 * 같은 코드가 3회 이상 나오면 주요 오류 패턴으로 승격한다.
 */
export interface ErrorCodeInfo {
    code: ErrorCode;
    label: string;        // 리포트 표·그래프에 쓰는 짧은 이름
    parentText: string;   // 학부모가 읽을 문장
    teacherHint: string;  // 교사가 다음 수업에서 무엇을 다룰지
}

export const ERROR_CODES: Record<ErrorCode, ErrorCodeInfo> = {
    'E-01': {
        code: 'E-01',
        label: '근거 확인',
        parentText: '고른 답을 뒷받침하는 문장이 어디에 있는지 물어봐주세요.',
        teacherHint: '답을 고른 뒤 그 근거가 몇 번째 문장인지 짚게 한다',
    },
    'E-02': {
        code: 'E-02',
        label: '낱말 뜻 확인',
        parentText: '낱말이나 표현의 뜻을 앞뒤 문장에서 어떻게 찾았는지 물어봐주세요.',
        teacherHint: '앞뒤 문장으로 뜻을 좁히는 연습. 사전 암기보다 문맥 추론',
    },
    'E-03': {
        code: 'E-03',
        label: '세부 내용 확인',
        parentText: '지문에 나온 대상·수치·차례를 다시 확인해보세요.',
        teacherHint: '누가·언제·몇 개를 표시하며 읽는 습관',
    },
    'E-04': {
        code: 'E-04',
        label: '추론 범위 확인',
        parentText: '글에서 알 수 있는 내용과 자신의 짐작을 어떻게 구분했는지 물어봐주세요.',
        teacherHint: '"글에 쓰여 있다 / 내 생각이다"를 갈라 말하게 한다',
    },
    'E-05': {
        code: 'E-05',
        label: '전체 흐름 확인',
        parentText: '문단의 내용과 글 전체의 흐름을 함께 설명해달라고 해보세요.',
        teacherHint: '문단마다 한 줄 요약을 붙이고 전체를 잇게 한다',
    },
    'E-06': {
        code: 'E-06',
        label: '지문과 배경지식 구분',
        parentText: '글에 쓰인 내용과 원래 알고 있던 내용을 구분해보세요.',
        teacherHint: '지문과 배경지식이 어긋나는 대목을 일부러 찾게 한다',
    },
    'E-07': {
        code: 'E-07',
        label: '질문 뜻 확인',
        parentText: '질문이 무엇을 묻는지 아이의 말로 다시 설명해달라고 해보세요.',
        teacherHint: '부정형 발문("~않는 것은?")에 표시하고 읽는 습관',
    },
};

export const ERROR_CODE_LIST: ErrorCodeInfo[] = Object.values(ERROR_CODES);

/** 같은 코드가 이 횟수 이상이면 리포트에서 '주요 오류 패턴'으로 올린다 */
export const ERROR_PATTERN_THRESHOLD = 3;

// --- 리포트 4대 영역 ---
//
// 출제는 5역량으로 하되, 리포트는 4대 영역으로 묶어 보여준다.
// 역량 하나하나는 문항 수가 적어 점수가 튀지만, 묶으면 밴드를 말할 수 있다.

export type ReportDomain = '어휘력' | '기본 이해력' | '구조 이해력' | '고차 이해력';

export const REPORT_DOMAINS: ReportDomain[] = ['어휘력', '기본 이해력', '구조 이해력', '고차 이해력'];

export const DOMAIN_OF_CATEGORY: Record<string, ReportDomain> = {
    '어휘력': '어휘력',
    '사실적 이해': '기본 이해력',
    '구조적 이해': '구조 이해력',
    '추론적 이해': '고차 이해력',
    '비판적 이해': '고차 이해력',
};

export const DOMAIN_DESCRIPTION: Record<ReportDomain, string> = {
    '어휘력': '문맥 속에서 낱말의 뜻을 잡아내는 힘',
    '기본 이해력': '글에 쓰여 있는 것을 정확히 확인하는 힘',
    '구조 이해력': '글의 짜임과 중심 내용을 파악하는 힘',
    '고차 이해력': '드러나지 않은 뜻을 유추하고 타당성을 따지는 힘',
};

/**
 * 밴드를 표기할 수 있는 최소 문항 수.
 * 이보다 적은 영역은 점수도 밴드도 내보내지 않는다 — 한 문항의 진폭이 너무 커서
 * 실력 변화가 아니라 잡음이 그려진다.
 */
export const MIN_ITEMS_FOR_BAND = 8;

/** 학년군별 1차시 영역 배분 (문항 수). 새 차시를 만들 때 이 표를 따른다. */
export const SESSION_BLUEPRINT: Record<GradeGroupType, {
    passageCount: number;
    categories: Record<string, number>;
    levels: Record<'기초' | '표준' | '심화', number>;
}> = {
    '초등 저학년': {
        passageCount: 4,
        categories: { '어휘력': 6, '사실적 이해': 4, '구조적 이해': 2, '추론적 이해': 0, '비판적 이해': 0 },
        levels: { '기초': 5, '표준': 5, '심화': 2 },
    },
    '초등 중학년': {
        passageCount: 4,
        categories: { '어휘력': 8, '사실적 이해': 8, '구조적 이해': 2, '추론적 이해': 2, '비판적 이해': 0 },
        levels: { '기초': 6, '표준': 9, '심화': 5 },
    },
    '초등 고학년': {
        passageCount: 5,
        categories: { '어휘력': 8, '사실적 이해': 8, '구조적 이해': 4, '추론적 이해': 5, '비판적 이해': 3 },
        levels: { '기초': 8, '표준': 13, '심화': 7 },
    },
    '중등': {
        passageCount: 6,
        categories: { '어휘력': 12, '사실적 이해': 8, '구조적 이해': 8, '추론적 이해': 4, '비판적 이해': 4 },
        levels: { '기초': 11, '표준': 16, '심화': 9 },
    },
};

/** 이 학년군에서 밴드를 표기할 수 있는 영역만 골라 준다 */
export const bandableDomains = (grade: GradeGroupType): ReportDomain[] => {
    const counts: Record<string, number> = {};
    const cats = SESSION_BLUEPRINT[grade].categories;
    for (const [cat, n] of Object.entries(cats)) {
        const d = DOMAIN_OF_CATEGORY[cat];
        if (d) counts[d] = (counts[d] || 0) + n;
    }
    return REPORT_DOMAINS.filter(d => (counts[d] || 0) >= MIN_ITEMS_FOR_BAND);
};

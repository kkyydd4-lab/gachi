import { AUTHORING_VERSION, type AssessmentPackage, type PackageInspection, type AuthoredQuestion } from '../types/assessmentAuthoring.js';
import { ASSESSMENT_CATEGORIES } from './assessment.js';

const GRADES = ['초등 저학년', '초등 중학년', '초등 고학년', '중등'] as const;
const plain = (text: string) => text.replace(/[㉠-㉯]?\[(?:밑줄|문장밑줄):([^\]]*)\]/g, '$1');
const normal = (text: string) => plain(text).replace(/\s+/g, ' ').trim();
const object = (value: unknown, keys: string[], at: string): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${at}: 항목 구조를 확인해주세요.`);
    if (Object.keys(value).some(key => !keys.includes(key))) throw new Error(`${at}: 허용하지 않는 항목이 있습니다. 승인 상태·번호·검토자 등은 입력하지 않습니다.`);
    return value as Record<string, unknown>;
};
const text = (value: unknown, at: string, max = 1500, optional = false) => {
    if (optional && value === undefined) return '';
    if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > max) throw new Error(`${at}: 비어 있거나 너무 긴 내용을 확인해주세요.`);
    if (/<\/?[a-z][^>]*>/i.test(value)) throw new Error(`${at}: HTML 태그 대신 일반 글 또는 밑줄 표식을 사용해주세요.`);
    return value.trim();
};
const list = (value: unknown, at: string, min: number, max: number): unknown[] => {
    if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error(`${at}: ${min}~${max}개 항목이 필요합니다.`);
    return value;
};

/** 형식·실제 인용의 일치 검사다. 문항 타당성이나 사실 정확도를 자동 확정하지 않는다. */
export function inspectAssessmentPackage(input: unknown): PackageInspection {
    const errors: string[] = [], warnings: string[] = [];
    try {
        const root = object(input, ['schemaVersion', 'title', 'gradeGroup', 'passages', 'shortResponse'], '평가');
        if (root.schemaVersion !== AUTHORING_VERSION) throw new Error(`schemaVersion은 ${AUTHORING_VERSION}이어야 합니다.`);
        if (!GRADES.includes(root.gradeGroup as any)) throw new Error('대상 학년군을 확인해주세요.');
        const value: AssessmentPackage = { schemaVersion: AUTHORING_VERSION, title: text(root.title, '평가 제목', 150), gradeGroup: root.gradeGroup as any,
            passages: list(root.passages, '지문', 1, 6).map((inputPassage, pi) => {
                const at = `${pi + 1}번 지문`, p = object(inputPassage, ['subject', 'title', 'content', 'sourceNote', 'questions'], at);
                const content = text(p.content, `${at} 본문`, 12000);
                const questions = list(p.questions, `${at} 문항`, 1, 30).map((inputQuestion, qi): AuthoredQuestion => {
                    const qt = `${at} ${qi + 1}번 문항`, q = object(inputQuestion, ['category', 'level', 'question', 'options', 'answer', 'rationale', 'evidenceQuotes', 'categoryReason', 'optionRationales', 'errorCodes', 'type', 'context'], qt);
                    if (!ASSESSMENT_CATEGORIES.includes(q.category as any)) throw new Error(`${qt}: 평가 영역을 확인해주세요.`);
                    if (!['기초', '표준', '심화'].includes(q.level as string)) throw new Error(`${qt}: 난도는 기초·표준·심화 중 하나입니다.`);
                    const options = list(q.options, `${qt} 보기`, 5, 5).map(v => text(v, `${qt} 보기`, 700));
                    if (new Set(options.map(normal)).size !== options.length) errors.push(`${qt}: 같은 보기가 반복됩니다.`);
                    if (!Number.isInteger(q.answer) || Number(q.answer) < 1 || Number(q.answer) > 5) throw new Error(`${qt}: 정답 번호는 1~5입니다.`);
                    const evidenceQuotes = list(q.evidenceQuotes, `${qt} 지문 근거`, 1, 4).map(v => text(v, `${qt} 근거`, 1500));
                    for (const quote of evidenceQuotes) if (!normal(quote) || !normal(content).includes(normal(quote))) errors.push(`${qt}: 근거 인용이 비어 있거나 지문에 없습니다: “${quote.slice(0, 70)}”`);
                    if (new Set(evidenceQuotes.map(normal)).size !== evidenceQuotes.length) errors.push(`${qt}: 근거 인용이 중복됩니다.`);
                    const result: AuthoredQuestion = { category: q.category as any, level: q.level as any, question: text(q.question, `${qt} 질문`), options, answer: Number(q.answer),
                        rationale: text(q.rationale, `${qt} 정답 해설`, 2500), evidenceQuotes, categoryReason: text(q.categoryReason, `${qt} 영역 선정 이유`),
                        optionRationales: list(q.optionRationales, `${qt} 보기별 설명`, 5, 5).map(v => text(v, `${qt} 보기별 설명`, 1500)) };
                    if (q.errorCodes !== undefined) {
                        const codes = list(q.errorCodes, `${qt} 오답 참고 유형`, 5, 5);
                        if (codes.some((code, index) => index === result.answer - 1 ? code !== null : typeof code !== 'string' || !/^E-0[1-7]$/.test(code))) errors.push(`${qt}: 정답 자리의 오류 유형은 null, 다른 자리는 E-01~E-07입니다.`);
                        result.errorCodes = codes as any;
                    }
                    if (q.type !== undefined) {
                        if (!['NORMAL', 'UNDERLINE_INTENT', 'BLANK_INFERENCE', 'BOX_EXAMPLE', 'SENTENCE_INSERTION'].includes(q.type as string)) throw new Error(`${qt}: 문제 표시 유형을 확인해주세요.`);
                        result.type = q.type as any;
                    }
                    if (q.context !== undefined) {
                        const context = object(q.context, ['content', 'type'], `${qt} 보기 상자`);
                        if (context.type !== undefined && !['BOX', 'NONE'].includes(context.type as string)) throw new Error(`${qt}: 보기 상자 유형을 확인해주세요.`);
                        result.context = { content: text(context.content, `${qt} 보기 상자`), ...(context.type ? { type: context.type as any } : {}) };
                    }
                    const lengths = options.map(o => o.length), answerLength = lengths[result.answer - 1];
                    const others = lengths.filter((_, index) => index !== result.answer - 1);
                    const average = others.reduce((a, b) => a + b, 0) / 4;
                    if (answerLength > average * 1.5 && answerLength - average >= 6) warnings.push(`${qt}: 정답 보기만 길어 길이로 답을 추측할 가능성을 검토해주세요.`);
                    if (result.category === '추론적 이해' && normal(content).includes(normal(options[result.answer - 1]))) warnings.push(`${qt}: 정답이 지문에 그대로 있습니다. 추론보다 사실 확인을 묻는지 검토해주세요.`);
                    return result;
                });
                return { subject: text(p.subject, `${at} 주제`, 150), title: text(p.title, `${at} 제목`, 150), content,
                    sourceNote: text(p.sourceNote, `${at} 제작·출처 메모`, 1500, true), questions };
            }) };
        if (root.shortResponse !== undefined) {
            const s = object(root.shortResponse, ['passageIndex', 'prompt', 'expectedUnderstanding', 'evidenceExamples', 'fullExample', 'partialExample'], '선택 서술형');
            if (value.gradeGroup !== '초등 중학년') throw new Error('현재 선택 서술형 연결은 초등 중학년만 지원합니다.');
            if (!Number.isInteger(s.passageIndex) || Number(s.passageIndex) < 1 || Number(s.passageIndex) > value.passages.length) throw new Error('서술형 대상 지문 번호를 확인해주세요.');
            const prompt = text(s.prompt, '서술형 질문');
            if (!/근거/.test(prompt) || !/두|둘|2/.test(prompt)) errors.push('서술형 질문에 지문 근거 두 가지를 설명하도록 명시해주세요.');
            const evidenceExamples = list(s.evidenceExamples, '서술형 근거', 2, 5).map(v => text(v, '서술형 근거'));
            const source = value.passages[Number(s.passageIndex) - 1].content;
            if (new Set(evidenceExamples.map(normal)).size !== evidenceExamples.length || evidenceExamples.some(v => !normal(v) || !normal(source).includes(normal(v)))) errors.push('서술형 근거는 대상 지문에 있는 서로 다른 인용 두 가지 이상이어야 합니다.');
            value.shortResponse = { passageIndex: Number(s.passageIndex), prompt, expectedUnderstanding: text(s.expectedUnderstanding, '서술형 확인 내용'), evidenceExamples,
                fullExample: text(s.fullExample, '서술형 확인 예시'), partialExample: text(s.partialExample, '서술형 부분 확인 예시') };
        }
        const questions = value.passages.flatMap(p => p.questions);
        if (questions.length > 100) errors.push('한 평가에는 최대 100문항까지 등록할 수 있습니다.');
        if (new Set(questions.map(q => normal(q.question))).size !== questions.length) warnings.push('같은 질문이 반복됩니다. 지문과 연결이 필요한 반복인지 검토해주세요.');
        if (value.gradeGroup === '초등 중학년' && (value.passages.length !== 4 || questions.length !== 20)) warnings.push('초3·4 제작 초안의 권장 구성은 지문 4개·객관식 20문항입니다. 다른 구성을 사용할 이유를 검토해주세요.');
        for (const category of ASSESSMENT_CATEGORIES) {
            const count = questions.filter(q => q.category === category).length;
            if (!count) warnings.push(`${category}: 문항이 없습니다. 이 영역은 평가했다고 설명할 수 없습니다.`);
        }
        warnings.push('형식 검사와 인용 일치는 정답의 유일성·사실 정확성·학년 적합성을 보장하지 않습니다. 직접 검토와 예비검사가 필요합니다.');
        return { value, errors, warnings };
    } catch (error) { return { errors: [...errors, error instanceof Error ? error.message : '입력 내용을 확인해주세요.'], warnings }; }
}

export function parseAssessmentPackage(raw: string): PackageInspection {
    if (raw.length > 250000) return { errors: ['가져오는 파일은 250KB 이하여야 합니다.'], warnings: [] };
    try {
        const clean = raw.replace(/^\uFEFF/, '').trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i, '$1');
        return inspectAssessmentPackage(JSON.parse(clean));
    } catch { return { errors: ['JSON 형식으로 가져와주세요. GPT 답변의 설명 부분을 제외하고 JSON만 복사해주세요.'], warnings: [] }; }
}

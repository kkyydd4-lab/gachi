import type { AssessmentResponseRecord, TestResult } from '../types';
import { ASSESSMENT_CATEGORIES } from './assessment';

export function summarizeParentReport(result: TestResult) {
    const count = (value: number) => Number.isInteger(value) && value >= 0;
    const raw = result.responseSummary;
    const validSummary = raw && [raw.total, raw.answered, raw.correct, raw.unanswered].every(count)
        && raw.total > 0 && raw.correct <= raw.answered && raw.answered + raw.unanswered === raw.total;
    // 과거 기록의 응답·미응답 수를 누락된 문항 기록에서 추정하지 않는다.
    const categoriesValid = result.competencies.every(c => count(c.total) && count(c.correct) && c.correct <= c.total);
    const total = raw ? (validSummary ? raw.total : null) : categoriesValid ? result.competencies.reduce((s, c) => s + c.total, 0) : null;
    const correct = raw ? (validSummary ? raw.correct : null) : categoriesValid ? result.competencies.reduce((s, c) => s + c.correct, 0) : null;
    const incorrect = validSummary ? raw.answered - raw.correct : null;
    const unanswered = validSummary ? raw.unanswered : null;
    const evidence = result.responseEvidence;
    const records = evidence?.responses || [];
    const validEvidence = result.verification === 'SERVER' && evidence?.version === 'selected-responses-v1'
        && validSummary && Array.isArray(evidence.sources) && Array.isArray(records) && records.length === raw.total
        && new Set(records.map(r => r.questionId)).size === records.length
        && records.every(r => {
            const source = evidence.sources[r.sourceIndex];
            const selected = r.selectedAnswer;
            return Number.isInteger(r.questionId) && Number.isInteger(r.sourceIndex) && r.sourceIndex >= 0
                && source && typeof source.title === 'string' && typeof source.content === 'string'
                && typeof r.question === 'string' && typeof r.category === 'string'
                && Array.isArray(r.options) && r.options.length > 0 && r.options.every(o => typeof o === 'string')
                && Number.isInteger(r.correctAnswer) && r.correctAnswer >= 1 && r.correctAnswer <= r.options.length
                && (selected === null || Number.isInteger(selected) && selected >= 1 && selected <= r.options.length)
                && r.outcome === (selected === null ? 'UNANSWERED' : selected === r.correctAnswer ? 'CORRECT' : 'INCORRECT');
        })
        && records.filter(r => r.outcome === 'CORRECT').length === raw.correct
        && records.filter(r => r.outcome === 'UNANSWERED').length === raw.unanswered;
    const responses: AssessmentResponseRecord[] = validEvidence ? records : [];
    const unassessed = ASSESSMENT_CATEGORIES.filter(label => !result.competencies.some(c => c.label === label && c.total > 0));
    const nextStep = total === null ? '결과의 응답 수를 확인하지 못했습니다. 기록을 먼저 확인해주세요.'
        : unanswered !== null && unanswered === total ? '아직 답을 고른 문항이 없습니다. 시간, 글의 이해, 화면 사용 중 어떤 점이 어려웠는지 먼저 들어주세요.'
        : unanswered ? '답하지 않은 문항은 오답과 다릅니다. 시간이 부족했는지, 글이나 질문이 어려웠는지 먼저 들어주세요.'
        : incorrect ? '다시 살펴볼 문항 하나를 고르고 “어느 문장을 보고 그렇게 생각했니?”라고 물어보세요. 선택지만으로 틀린 이유를 단정하지 않습니다.'
        : '정답을 고른 문항 하나에서 “어느 문장을 보고 그렇게 생각했니?”라고 물어보세요. 정답을 고른 이유까지 이번 평가에서 확인한 것은 아닙니다.';
    return { total, correct, incorrect, unanswered, unassessed, responses,
        sources: validEvidence ? evidence.sources : [], evidenceAvailable: !!validEvidence, nextStep };
}

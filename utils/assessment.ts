import { DiagnosticPassage, TestResult, CompetencyData, AssessmentResponseRecord } from '../types.js';
import { buildDomainResults, buildErrorPattern, attachErrorCodes } from './scoring.js';

export const ASSESSMENT_CATEGORIES = ['어휘력', '사실적 이해', '추론적 이해', '비판적 이해', '구조적 이해'] as const;
export const SCORING_VERSION = 'observed-responses-v1';

/** 응답에서 확인한 사실만 저장한다. 규준·수준·향상 예측은 생성하지 않는다. */
export function scoreAssessment(passages: DiagnosticPassage[], answers: Record<number, number>, attemptId: string, learningSessionId: string): TestResult {
    const questions = passages.flatMap(p => p.questions);
    if (!questions.length) throw new Error('채점할 문항이 없습니다.');
    if (new Set(questions.map(q => q.id)).size !== questions.length) throw new Error('문항 번호가 중복되었습니다.');
    const validAnswers: Record<number, number> = {};
    for (const q of questions) {
        const choice = answers[q.id];
        if (Number.isInteger(choice) && choice >= 1 && choice <= q.options.length) validAnswers[q.id] = choice;
    }
    const correct = questions.filter(q => validAnswers[q.id] === q.answer).length;
    const answered = Object.keys(validAnswers).length;
    const competencies: CompetencyData[] = ASSESSMENT_CATEGORIES.map(label => {
        const items = questions.filter(q => q.category === label);
        const correct = items.filter(q => validAnswers[q.id] === q.answer).length;
        return { label, total: items.length, correct,
            answered: items.filter(q => validAnswers[q.id] !== undefined).length,
            score: items.length ? Math.round(correct / items.length * 100) : 0 };
    });
    const wrongAnswers = questions.filter(q => validAnswers[q.id] !== q.answer).map(q => ({
        questionId: q.id, passageTitle: passages.find(p => p.questions.some(item => item.id === q.id))?.title || '',
        category: q.category, question: q.question, options: q.options,
        userAnswer: validAnswers[q.id] ?? 0, correctAnswer: q.answer, rationale: q.rationale || '',
    }));
    const responses: AssessmentResponseRecord[] = passages.flatMap((passage, sourceIndex) => passage.questions.map(q => ({
        questionId: q.id, sourceIndex, category: q.category, question: q.question, options: [...q.options],
        ...(q.context ? { context: { ...q.context } } : {}),
        selectedAnswer: validAnswers[q.id] ?? null, correctAnswer: q.answer,
        outcome: validAnswers[q.id] === undefined ? 'UNANSWERED' : validAnswers[q.id] === q.answer ? 'CORRECT' : 'INCORRECT',
    })));
    return {
        attemptId, learningSessionId, scoringVersion: SCORING_VERSION,
        generatedAt: new Date().toISOString(), totalScore: Math.round(correct / questions.length * 100),
        responseSummary: { total: questions.length, answered, correct, unanswered: questions.length - answered },
        responseEvidence: { version: 'selected-responses-v1', sources: passages.map(p => ({ title: p.title, content: p.content })), responses },
        competencies, wrongAnswers: attachErrorCodes(wrongAnswers, questions, validAnswers),
        domains: buildDomainResults(questions, validAnswers).map(d => ({ ...d, band: null })),
        errorPattern: buildErrorPattern(questions, validAnswers), isProvisional: true,
    };
}

/** 0문항은 약점이 아니다. 소수 문항·미응답에서 능력 유형을 추정하지 않는다. */
export function describeAssessment(result: TestResult) {
    const evaluated = result.competencies.filter(c => c.total > 0);
    const total = result.responseSummary?.total ?? evaluated.reduce((sum, c) => sum + c.total, 0);
    const correct = result.responseSummary?.correct ?? evaluated.reduce((sum, c) => sum + c.correct, 0);
    const unanswered = result.responseSummary?.unanswered;
    const unassessed = ASSESSMENT_CATEGORIES.filter(label => !evaluated.some(c => c.label === label));
    return {
        total, correct, unanswered, unassessed,
        overallAssessment: `이번 평가에서는 ${total}문항 중 ${correct}문항에 정답을 골랐습니다.`
            + (unanswered ? ` 미응답 ${unanswered}문항이 포함되어 있어 풀이 과정을 먼저 확인해주세요.` : '')
            + (unassessed.length ? ` ${unassessed.join('·')}은 이번에 평가하지 않았습니다.` : '')
            + ' 이 결과만으로 학년 수준이나 문해력 전체를 판정하지 않습니다.',
        recommendation: '함께 읽은 짧은 글에서 “그렇게 생각한 근거가 어느 문장에 있니?”라고 물어보고, 아이가 고른 답의 이유를 들어주세요. 틀린 이유는 선택지만으로 확정할 수 없습니다.',
    };
}

/** 같은 시도의 저장 재시도는 이력을 늘리거나 교사 메모를 지우지 않는다. */
export function mergeAssessmentResult(current: { testResult?: TestResult; testHistory?: TestResult[] }, incoming: TestResult) {
    const same = (a: TestResult, b: TestResult) => a.attemptId && b.attemptId
        ? a.attemptId === b.attemptId : a.generatedAt === b.generatedAt;
    const history = [...(current.testHistory || [])];
    const existing = (current.testResult && same(current.testResult, incoming) ? current.testResult : undefined)
        || history.find(item => same(item, incoming));
    const result = existing || incoming;
    if (!history.some(item => same(item, incoming))) history.push(result);
    const latest = current.testResult && current.testResult.generatedAt > result.generatedAt ? current.testResult : result;
    return { testResult: latest, testHistory: history };
}

import { Asset, DiagnosticPassage, GradeGroupType, LearningSession, TestSession } from '../types.js';
import { ASSESSMENT_CATEGORIES } from './assessment.js';

export const isApproved = (item: { status?: string }) => item.status === 'APPROVED';

const usablePassage = (passage: DiagnosticPassage): boolean => {
    if (!passage || typeof passage.content !== 'string' || !passage.content.trim()
        || typeof passage.title !== 'string' || !passage.title.trim()
        || !Array.isArray(passage.questions) || !passage.questions.length) return false;
    return passage.questions.every(q => q && typeof q.question === 'string' && q.question.trim()
        && ASSESSMENT_CATEGORIES.includes(q.category) && Array.isArray(q.options) && q.options.length >= 2
        && q.options.every(o => typeof o === 'string' && o.trim())
        && Number.isInteger(q.answer) && q.answer >= 1 && q.answer <= q.options.length && q.reviewStatus?.passed !== false);
};

/** 원본 문항과 소유자·학년이 일치할 때만 기존 답을 복구한다. */
export function recoverAssessmentAnswers(session: TestSession | null, ownerUid: string, gradeGroup: GradeGroupType): Record<number, number> | null {
    const delivery = session?.delivery;
    if (!session || session.userId !== ownerUid || delivery?.gradeGroup !== gradeGroup
        || !Number.isFinite(delivery?.deadlineAt) || !Array.isArray(delivery?.passages) || !delivery.passages.length
        || !Array.isArray(session.questionLogs) || !session.summary || !Number.isFinite(Date.parse(session.summary.startedAt))
        || typeof delivery.learningSessionId !== 'string' || !delivery.learningSessionId
        || !delivery.passages.every(usablePassage)
        || (session.pendingResult && session.pendingResult.attemptId !== session.sessionId)
        || (session.summary.completedAt && !session.pendingResult)) return null;
    const questions = delivery.passages.flatMap(p => Array.isArray(p.questions) ? p.questions : []);
    if (!questions.length || questions.some(q => !Number.isInteger(q.id) || q.id < 1)
        || new Set(questions.map(q => q.id)).size !== questions.length) return null;
    const answers: Record<number, number> = {};
    for (const log of session.questionLogs) {
        if (!log) continue;
        const q = questions.find(q => q.id === log.questionId);
        if (q && Number.isInteger(log.userChoice) && log.userChoice! >= 1 && log.userChoice! <= q.options.length) answers[q.id] = log.userChoice!;
    }
    return answers;
}

/** 승인된 차시의 지문이 하나라도 누락되면 축소 시험 대신 준비 오류로 처리한다. */
export function resolveApprovedSession(session: LearningSession, assets: Asset[], gradeGroup: GradeGroupType): DiagnosticPassage[] {
    if (!isApproved(session) || session.gradeGroup !== gradeGroup || !Array.isArray(session.assetIds) || !session.assetIds.length
        || new Set(session.assetIds).size !== session.assetIds.length) throw new Error('승인된 차시 구성을 확인해주세요.');
    let questionId = 1;
    return session.assetIds.map(id => {
        const asset = assets.find(a => a.assetId === id && isApproved(a) && a.gradeGroup === gradeGroup);
        if (!asset) throw new Error('차시의 승인 지문이 누락되었습니다.');
        if (!usablePassage(asset)) throw new Error('차시 문항 구성을 확인해주세요.');
        return { assetId: id, subject: asset.subject, title: asset.title, content: asset.content,
            questions: asset.questions.map(q => ({ ...q, id: questionId++ })) };
    });
}

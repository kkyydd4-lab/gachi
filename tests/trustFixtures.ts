import { Asset, DiagnosticPassage, LearningSession, TestSession, UserAccount } from '../types';
export const gradeGroup = '초등 저학년' as const;
export const asset: Asset = {
    assetId: 'approved-a', gradeGroup, status: 'APPROVED', createdAt: '2026-10-09',
    subject: '이야기', title: '짧은 글', content: '아이가 친구와 함께 책을 읽었습니다.',
    questions: Array.from({ length: 12 }, (_, i) => ({
        id: i + 1, category: i < 6 ? '어휘력' : i < 10 ? '사실적 이해' : '구조적 이해',
        question: `문제 ${i + 1}`, options: ['정답', '다른 답'], answer: 1,
    })),
};
export const form: LearningSession = { sessionId: 'approved-form', gradeGroup, status: 'APPROVED', title: '승인 평가', assetIds: [asset.assetId], createdAt: '2026-10-09' };
export const passages: DiagnosticPassage[] = [asset];
export const allCorrect = Object.fromEntries(asset.questions.map(q => [q.id, 1]));
export const user: UserAccount = { id: 'test-student', uid: 'local-student', password: '', name: '예시 학생', role: 'STUDENT', school: '예시 학교', grade: '초등 2학년', phone: '', signupDate: '2026-10-09' };
export function sessionFixture(): TestSession {
    return { sessionId: 'local-attempt', userId: user.uid!, userInfo: { grade: user.grade, school: user.school },
        summary: { totalScore: 0, totalQuestions: 0, correctCount: 0, durationSec: 0, startedAt: new Date().toISOString(), categoryScores: {} },
        questionLogs: [], delivery: { passages, gradeGroup, learningSessionId: form.sessionId, deadlineAt: Date.now() + 60_000 } };
}

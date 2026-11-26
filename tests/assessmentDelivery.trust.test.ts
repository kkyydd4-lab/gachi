import { describe, expect, it } from 'vitest';
import { isApproved, resolveApprovedSession, recoverAssessmentAnswers } from '../utils/assessmentDelivery';
import { asset, form, gradeGroup, sessionFixture, user } from './trustFixtures';

describe('승인된 평가의 완전한 출제', () => {
    it.each(['CANDIDATE', 'DRAFT', 'REJECTED', 'ARCHIVED', undefined])('%s 자료는 승인으로 간주하지 않는다', status => {
        expect(isApproved({ status })).toBe(false);
    });
    it('원본을 변경하지 않고 차시 순서로 문항 번호와 지문 출처를 고정한다', () => {
        const loaded = resolveApprovedSession(form, [asset], gradeGroup);
        expect(loaded[0].assetId).toBe(asset.assetId);
        expect(loaded[0].questions.map(q => q.id)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
        expect(loaded[0].questions[0]).not.toBe(asset.questions[0]);
    });
    it('일부 지문만 있는 차시를 축소 출제하지 않는다', () => {
        expect(() => resolveApprovedSession({ ...form, assetIds: [asset.assetId, 'missing'] }, [asset], gradeGroup)).toThrow();
        expect(() => resolveApprovedSession(form, [{ ...asset, status: 'CANDIDATE' }], gradeGroup)).toThrow();
    });
    it('잘못된 정답 번호, 중복 지문, 다른 학년, 검토 탈락 문항을 출제하지 않는다', () => {
        expect(() => resolveApprovedSession(form, [{ ...asset, questions: [{ ...asset.questions[0], answer: 99 }] }], gradeGroup)).toThrow();
        expect(() => resolveApprovedSession({ ...form, assetIds: [asset.assetId, asset.assetId] }, [asset], gradeGroup)).toThrow();
        expect(() => resolveApprovedSession(form, [asset], '중등')).toThrow();
        expect(() => resolveApprovedSession(form, [{ ...asset, questions: [{ ...asset.questions[0], reviewStatus: { passed: false, feedback: '' } }] }], gradeGroup)).toThrow();
    });
});

describe('원본이 고정된 응시 복구', () => {
    it('손상된 문항이나 다른 시도의 결과가 붙은 복구 기록을 사용하지 않는다', () => {
        const broken = sessionFixture();
        broken.delivery!.passages = [{ ...asset, questions: [null as any] }];
        expect(recoverAssessmentAnswers(broken, user.uid!, gradeGroup)).toBeNull();
        const mismatch = sessionFixture();
        mismatch.pendingResult = { attemptId: 'other-attempt' } as any;
        expect(recoverAssessmentAnswers(mismatch, user.uid!, gradeGroup)).toBeNull();
    });
    it('같은 소유자와 학년의 원본에 존재하는 유효 답만 복구한다', () => {
        const session = sessionFixture();
        session.questionLogs = [1, 999].map(questionId => ({ questionId, userChoice: 1, category: '어휘력', isCorrect: true, timeSpent: 10, timestamp: new Date().toISOString() }));
        expect(recoverAssessmentAnswers(session, user.uid!, gradeGroup)).toEqual({ 1: 1 });
        expect(session.delivery!.deadlineAt).toBeGreaterThan(Date.now());
    });
    it('다른 사용자·학년 및 원본 없는 이전 방식의 답안은 복구하지 않는다', () => {
        const session = sessionFixture();
        expect(recoverAssessmentAnswers(session, 'different-user', gradeGroup)).toBeNull();
        expect(recoverAssessmentAnswers(session, user.uid!, '중등')).toBeNull();
        delete session.delivery;
        expect(recoverAssessmentAnswers(session, user.uid!, gradeGroup)).toBeNull();
    });
    it('기한이 지난 원본도 같은 종료 시각을 유지하여 자동 제출할 수 있다', () => {
        const session = sessionFixture();
        session.delivery!.deadlineAt = Date.now() - 10_000;
        expect(recoverAssessmentAnswers(session, user.uid!, gradeGroup)).toEqual({});
        expect(session.delivery!.deadlineAt).toBeLessThan(Date.now());
    });
});

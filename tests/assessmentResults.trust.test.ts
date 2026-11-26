import { describe, expect, it } from 'vitest';
import { user, passages, allCorrect, form } from './trustFixtures';
import { scoreAssessment } from '../utils/assessment';
import { applyAssessmentResults } from '../utils/assessmentResults';
describe('리포트의 확정 결과 출처', () => {
    const verified = scoreAssessment(passages, allCorrect, 'server-attempt', form.sessionId);
    it('이전 프로필에 서버 확인 표시가 있어도 보호된 결과가 없으면 참고 기록이다', () => {
        const profile = applyAssessmentResults({ ...user, testResult: { ...verified, verification: 'SERVER', verifiedAt: 'fake' } }, []);
        expect(profile.testResult?.verification).toBe('LEGACY');
    });
    it('미래 날짜·조작 점수가 있는 프로필 대신 보호된 결과의 점수를 선택한다', () => {
        const profile = applyAssessmentResults({ ...user, testResult: { ...verified, totalScore: 0, generatedAt: '2099-01-01' } }, [{ result: verified }]);
        expect(profile.testResult?.totalScore).toBe(100);
        expect(profile.testResult?.generatedAt).toBe(verified.generatedAt);
        expect(profile.testResult?.verification).toBe('SERVER');
        expect(profile.testHistory).toHaveLength(1);
    });
    it('이전 결과를 보존하면서 교사 메모를 해당 응시에만 연결한다', () => {
        const old = { ...verified, attemptId: 'legacy', teacherNote: '다른 응시 메모' };
        const profile = applyAssessmentResults({ ...user, testResult: old, testHistory: [old] }, [{ result: verified }]);
        expect(profile.testHistory).toHaveLength(2);
        expect(profile.testHistory?.find(r => r.attemptId === 'legacy')?.verification).toBe('LEGACY');
        expect(profile.testResult).not.toHaveProperty('teacherNote');
        expect(applyAssessmentResults({ ...user, testResult: { ...verified, teacherNote: '해당 응시 메모' } }, [{ result: verified }]).testResult?.teacherNote).toBe('해당 응시 메모');
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionFixture, passages, allCorrect, form } from './trustFixtures';
import { scoreAssessment } from '../utils/assessment';
const mocks = vi.hoisted(() => ({ setDoc: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../services/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), doc: vi.fn(), setDoc: mocks.setDoc, updateDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn() }));
import { saveSessionToFirebase, logDropOff, recoverSession } from '../services/analytics';
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); });
describe('응시 로그 저장과 브라우저 복구 기록', () => {
    it('이전 브라우저 로그·점수를 확정 기록으로 전송하지 않는다', async () => {
        const session = sessionFixture();
        session.pendingResult = scoreAssessment(passages, allCorrect, session.sessionId, form.sessionId);
        session.learningSessionId = undefined;
        expect(await saveSessionToFirebase(session)).toBe(false);
        expect(mocks.setDoc).not.toHaveBeenCalled();
        expect(session.delivery).toBeDefined();
        expect(session.pendingResult).toBeDefined();
    });
    it('새로고침 이탈 위치를 원본과 함께 복구 기록에 남긴다', () => {
        const session = sessionFixture();
        logDropOff(session, 1, 0, 'CLOSE');
        expect(recoverSession()?.dropOff?.reason).toBe('CLOSE');
        expect(recoverSession()?.delivery?.deadlineAt).toBe(session.delivery?.deadlineAt);
    });
});

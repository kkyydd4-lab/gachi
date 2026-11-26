import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asset, form, user, passages, allCorrect } from './trustFixtures';
import { scoreAssessment } from '../utils/assessment';
const mocks = vi.hoisted(() => ({ getDocs: vi.fn(), transaction: vi.fn(), update: vi.fn(), get: vi.fn(), auth: { currentUser: { uid: 'local-student' } } }));
vi.mock('../services/firebase', () => ({ auth: mocks.auth, db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(), getDocs: mocks.getDocs,
    setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), query: vi.fn(), where: vi.fn(),
    runTransaction: mocks.transaction,
}));
import { AssetService, LearningSessionService, AuthService } from '../services/api';
function snapshot(values: Array<{ id: string; data: () => object }>) {
    return { docs: values, forEach: (fn: (value: typeof values[number]) => void) => values.forEach(fn) };
}
beforeEach(() => vi.clearAllMocks());

describe('실제 서비스의 승인 필터', () => {
    it('승인 지문만 반환하고 상태 없는 이전 지문과 후보를 제외한다', async () => {
        mocks.getDocs.mockResolvedValue(snapshot(['APPROVED', 'CANDIDATE', 'REJECTED', undefined].map((status, i) => ({ id: `asset-${i}`, data: () => ({ ...asset, status }) }))));
        expect((await AssetService.getApprovedAssets(asset.gradeGroup)).map(a => a.assetId)).toEqual(['asset-0']);
    });
    it('승인 차시만 반환하며 실제 문서 ID로 참조한다', async () => {
        mocks.getDocs.mockResolvedValue(snapshot(['APPROVED', 'DRAFT', 'ARCHIVED', undefined].map((status, i) => ({ id: `form-${i}`, data: () => ({ ...form, status }) }))));
        expect((await LearningSessionService.getApprovedSessions(form.gradeGroup)).map(s => s.sessionId)).toEqual(['form-0']);
    });
});

describe('이전 결과 저장 경로 차단', () => {
    it.each(['local-student', 'someone-else'])('브라우저 점수를 %s 계정에 직접 저장하지 않는다', async uid => {
        const result = scoreAssessment(passages, allCorrect, 'attempt', form.sessionId);
        await expect(AuthService.updateUserResult({ ...user, uid, testResult: result })).rejects.toThrow('평가 서버');
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.update).not.toHaveBeenCalled();
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn(), execute: vi.fn() }));
vi.mock('../api/_lib/verifyAuth.js', () => ({ verifyFirebaseToken: mocks.verify }));
vi.mock('../api/_lib/adminFirestore.js', () => ({ adminFirestore: mocks.db }));
vi.mock('../api/_lib/assessmentEngine.js', async importOriginal => ({ ...await importOriginal<object>(), executeAssessment: mocks.execute }));
import handler from '../api/assessment';
beforeEach(() => { vi.clearAllMocks(); mocks.verify.mockResolvedValue({ uid: 'verified-student' }); mocks.db.mockReturnValue('protected-db'); });
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() });
describe('실제 평가 API의 인증·요청 처리', () => {
    it('인증 실패 시 서버 저장에 접근하지 않는다', async () => {
        mocks.verify.mockResolvedValue(null);
        const res = response();
        await handler({ method: 'POST', headers: {}, body: { action: 'start', requestId: 'request_0000000001' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(401); expect(mocks.db).not.toHaveBeenCalled();
    });
    it('인증된 UID만 전달하고 요청에서 점수·타인 UID를 받지 않는다', async () => {
        const res = response();
        await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { action: 'submit', attemptId: 'attempt_0000000001', totalScore: 100, userId: 'other' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(400); expect(mocks.execute).not.toHaveBeenCalled();
    });
    it('정상 요청은 확인된 인증 사용자로 처리하고 응답 캐시를 금지한다', async () => {
        mocks.execute.mockResolvedValue({ status: 'COMPLETED' });
        const res = response();
        const body = { action: 'submit', attemptId: 'attempt_0000000001' };
        await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body } as any, res as any);
        expect(mocks.execute).toHaveBeenCalledWith('protected-db', 'verified-student', body);
        expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
        expect(res.status).toHaveBeenCalledWith(200);
    });
    it('서버 인증 설정 실패를 내부 정보 없이 안내한다', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.db.mockImplementation(() => { throw new Error('private credential details'); });
        const res = response();
        await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { action: 'start', requestId: 'request_0000000001' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(503);
        expect(JSON.stringify(res.json.mock.calls)).not.toContain('private credential');
        expect(JSON.stringify(log.mock.calls)).not.toContain('private credential');
        log.mockRestore();
    });
});

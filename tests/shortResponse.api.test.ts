import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn(), execute: vi.fn() }));
vi.mock('../api/_lib/verifyAuth.js', () => ({ verifyFirebaseToken: mocks.verify }));
vi.mock('../api/_lib/adminFirestore.js', () => ({ adminFirestore: mocks.db }));
vi.mock('../api/_lib/shortResponseEngine.js', async original => ({ ...await original<object>(), executeShortResponse: mocks.execute }));
import handler from '../api/short-response';
import { validateShortResponse } from '../api/_lib/shortResponseEngine';
beforeEach(() => { vi.clearAllMocks(); mocks.verify.mockResolvedValue({ uid: 'verified-user' }); mocks.db.mockReturnValue('server-db'); });
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() });
describe('서술형 API의 인증과 오류 처리', () => {
    it('인증 없이 응답·검토 기록에 접근하지 못한다', async () => {
        mocks.verify.mockResolvedValue(null); const res = response();
        await handler({ method: 'POST', headers: {}, body: { action: 'queue' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(401); expect(mocks.db).not.toHaveBeenCalled();
    });
    it('확인된 UID를 서버에 전달하고 응답 캐시를 금지한다', async () => {
        const res = response(); mocks.execute.mockResolvedValue([]);
        await handler({ method: 'POST', headers: {}, body: { action: 'queue' } } as any, res as any);
        expect(mocks.execute).toHaveBeenCalledWith('server-db', 'verified-user', { action: 'queue' });
        expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    });
    it('요청에서 본인 UID·교사 확인자·임의 점수를 받지 않는다', () => {
        for (const patch of [{ uid: 'admin' }, { teacherUid: 'other' }, { score: 100 }]) expect(() => validateShortResponse({ action: 'status', attemptId: 'attempt', ...patch })).toThrow();
    });
    it('서버 실패는 내부 정보 없이 실패로 안내한다', async () => {
        mocks.execute.mockRejectedValue(new Error('private secret')); const log = vi.spyOn(console, 'error').mockImplementation(() => {}); const res = response();
        await handler({ method: 'POST', headers: {}, body: { action: 'queue' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(503); expect(JSON.stringify(res.json.mock.calls)).not.toContain('private secret');
        expect(JSON.stringify(log.mock.calls)).not.toContain('private secret'); log.mockRestore();
    });
});

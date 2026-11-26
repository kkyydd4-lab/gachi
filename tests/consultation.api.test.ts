import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ verify: vi.fn(), execute: vi.fn(), db: vi.fn() }));
vi.mock('../api/_lib/verifyAuth.js', () => ({ verifyFirebaseToken: mocks.verify }));
vi.mock('../api/_lib/adminFirestore.js', () => ({ adminFirestore: mocks.db }));
vi.mock('../api/_lib/consultationEngine.js', async importOriginal => ({ ...await importOriginal<typeof import('../api/_lib/consultationEngine')>(), executeConsultation: mocks.execute }));
import handler from '../api/consultation';
beforeEach(() => { vi.clearAllMocks(); mocks.verify.mockResolvedValue({ uid: 'verified-user' }); mocks.db.mockReturnValue('trusted-db'); mocks.execute.mockResolvedValue(null); });
const response = () => ({ setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() });
describe('상담 API 인증과 요청 실패', () => {
    it('인증되지 않은 요청은 저장소에 접근하지 않는다', async () => {
        mocks.verify.mockResolvedValue(null); const res = response();
        await handler({ method: 'POST', headers: {}, body: { action: 'status' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(401); expect(mocks.db).not.toHaveBeenCalled(); expect(mocks.execute).not.toHaveBeenCalled();
    });
    it('요청에 끼워 넣은 사용자·역할 대신 검증된 로그인 계정으로 처리한다', async () => {
        const res = response(); await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { action: 'status', uid: 'admin', role: 'ADMIN' } } as any, res as any);
        expect(mocks.execute).toHaveBeenCalledWith('trusted-db', 'verified-user', { action: 'status' }); expect(res.status).toHaveBeenCalledWith(200);
    });
    it('저장 실패를 접수 성공으로 표시하지 않으며 원본 오류를 응답에 노출하지 않는다', async () => {
        mocks.execute.mockRejectedValue(new Error('private credential')); const res = response();
        await handler({ method: 'POST', headers: {}, body: { action: 'status' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(503); expect(JSON.stringify(res.json.mock.calls)).not.toContain('private credential');
    });
});

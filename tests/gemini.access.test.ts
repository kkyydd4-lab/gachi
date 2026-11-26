import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ verify: vi.fn(), access: vi.fn(), generate: vi.fn() }));
vi.mock('../api/_lib/verifyAuth.js', () => ({ verifyFirebaseToken: mocks.verify }));
vi.mock('../api/_lib/checkAccountAccess.js', () => ({ checkAccountAccess: mocks.access }));
vi.mock('../api/_lib/generate.js', () => ({ runGeneration: mocks.generate, toCleanErrorMessage: () => '오류' }));
import handler from '../api/gemini';
beforeEach(() => { vi.clearAllMocks(); mocks.verify.mockResolvedValue({ uid: 'verified-uid' }); mocks.generate.mockResolvedValue({ text: '분석' }); });
describe('실제 AI API의 승인 차단', () => {
    it.each([['DENIED', 403], ['UNAVAILABLE', 503]])('%s 상태에서 AI 생성을 호출하지 않는다', async (access, code) => {
        mocks.access.mockResolvedValue(access);
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await handler({ method: 'POST', headers: { authorization: 'Bearer verified-token' }, body: { prompt: '분석', role: 'ADMIN', teacherApproval: 'APPROVED' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(code);
        expect(mocks.generate).not.toHaveBeenCalled();
        expect(mocks.access).toHaveBeenCalledWith('verified-uid', 'Bearer verified-token', expect.any(String));
    });
    it('인증 실패 시 프로필 조회와 AI 생성을 모두 중단한다', async () => {
        mocks.verify.mockResolvedValue(null);
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await handler({ method: 'POST', headers: {}, body: { prompt: '분석' } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(mocks.access).not.toHaveBeenCalled();
        expect(mocks.generate).not.toHaveBeenCalled();
    });
    it('서버가 확인한 이용 계정의 요청만 생성으로 전달한다', async () => {
        mocks.access.mockResolvedValue('ALLOWED');
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { prompt: '분석' } } as any, res as any);
        expect(mocks.generate).toHaveBeenCalledWith('분석', {}, []);
        expect(res.status).toHaveBeenCalledWith(200);
    });
});

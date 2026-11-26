import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn(), execute: vi.fn() }));
vi.mock('../api/_lib/verifyAuth.js', () => ({ verifyFirebaseToken: mocks.verify }));
vi.mock('../api/_lib/adminFirestore.js', () => ({ adminFirestore: mocks.db }));
vi.mock('../api/_lib/assessmentAuthoringEngine.js', async original => ({ ...await original<object>(), executeAuthoring: mocks.execute }));
import handler from '../api/assessment-authoring';
import { AuthoringError, validateAuthoringCommand } from '../api/_lib/assessmentAuthoringEngine';
import { authored } from './assessmentAuthoringFixtures';
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() });
const save = () => ({ action: 'save', requestId: 'request-001', baseSessionId: '', package: authored() });
beforeEach(() => { vi.clearAllMocks(); mocks.verify.mockResolvedValue({ uid: 'verified-admin' }); mocks.db.mockReturnValue('server-db'); });
describe('문항 등록 API 경계', () => {
    it('인증과 POST를 요구하며 원본 응답은 캐시하지 않는다', async () => {
        const res = response(); await handler({ method: 'GET' } as any, res as any); expect(res.status).toHaveBeenCalledWith(405);
        mocks.verify.mockResolvedValue(null); await handler({ method: 'POST', headers: {}, body: save() } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(401); expect(mocks.execute).not.toHaveBeenCalled(); expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    });
    it('본문의 검토자나 승인 상태를 거부하고 확인된 UID만 서버에 전달한다', async () => {
        expect(() => validateAuthoringCommand({ ...save(), approvedBy: 'forged' })).toThrow();
        expect(() => validateAuthoringCommand({ action: 'toString' })).toThrow(AuthoringError);
        const res = response(); mocks.execute.mockResolvedValue({}); await handler({ method: 'POST', headers: {}, body: save() } as any, res as any);
        expect(mocks.execute).toHaveBeenCalledWith('server-db', 'verified-admin', validateAuthoringCommand(save()));
    });
    it('서버에서 근거 오류와 잘못된 검토 체크를 다시 검사한다', () => {
        const b = save(); b.package.passages[0].questions[0].evidenceQuotes = ['없는 문장']; expect(() => validateAuthoringCommand(b)).toThrow();
        expect(() => validateAuthoringCommand({ action: 'approve', sessionId: 's', expectedHash: 'a'.repeat(64), passageChecks: [1], questionChecks: [true], shortResponseChecked: false, warningsChecked: true })).toThrow();
    });
    it('권한·충돌 오류를 전달하되 내부 실패 정보는 노출하지 않는다', async () => {
        const res = response(); mocks.execute.mockRejectedValue(new AuthoringError(409, '원본 충돌'));
        await handler({ method: 'POST', headers: {}, body: save() } as any, res as any); expect(res.status).toHaveBeenCalledWith(409);
        const log = vi.spyOn(console, 'error').mockImplementation(() => {}); mocks.execute.mockRejectedValue(new Error('private secret'));
        await handler({ method: 'POST', headers: {}, body: save() } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(503); expect(JSON.stringify(res.json.mock.calls) + JSON.stringify(log.mock.calls)).not.toContain('private secret'); log.mockRestore();
    });
    it('큰 요청은 서버 작업 전에 거부한다', async () => {
        const res = response(); await handler({ method: 'POST', headers: {}, body: { text: '가'.repeat(270000) } } as any, res as any);
        expect(res.status).toHaveBeenCalledWith(413); expect(mocks.execute).not.toHaveBeenCalled();
    });
});

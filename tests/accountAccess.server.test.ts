import { describe, expect, it, vi } from 'vitest';
import { checkAccountAccess } from '../api/_lib/checkAccountAccess';
const ok = (fields: object) => ({ ok: true, status: 200, json: async () => ({ fields }) });
const denied = { ok: false, status: 404 };
const teacher = { role: { stringValue: 'TEACHER' }, academyId: { stringValue: 'academy-a' } };
const approved = { active: { booleanValue: true }, academyId: { stringValue: 'academy-a' } };

describe('AI 호출 직전 서버의 계정 권한 확인', () => {
    it('진단 동의만 있는 학생의 직접 AI 호출을 거부한다', async () => {
        const fetcher = vi.fn().mockResolvedValue(ok({ role: { stringValue: 'STUDENT' }, consentScope: { stringValue: 'DIAGNOSTIC_V1' } }));
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('DENIED');
        expect((fetcher.mock.calls[0][0] as URL).searchParams.getAll('mask.fieldPaths')).toContain('consentScope');
    });
    it.each(['STUDENT', 'ADMIN'])('인증된 %s 프로필로 이용한다', async role => {
        const fetcher = vi.fn().mockResolvedValue(ok({ role: { stringValue: role } }));
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('ALLOWED');
        expect(fetcher).toHaveBeenCalledOnce();
    });
    it('로그인만 완료되고 프로필이 없는 계정은 거부한다', async () => {
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', vi.fn().mockResolvedValue(denied))).toBe('DENIED');
    });
    it('프로필의 승인 플래그만 가진 교사는 거부한다', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(ok({ ...teacher, teacherApproval: { stringValue: 'APPROVED' } })).mockResolvedValueOnce(denied);
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('DENIED');
    });
    it.each([{ ...approved, active: { booleanValue: false } }, { ...approved, academyId: { stringValue: 'academy-b' } }])('취소되거나 다른 지점의 승인으로는 이용하지 못한다', async approval => {
        const fetcher = vi.fn().mockResolvedValueOnce(ok(teacher)).mockResolvedValueOnce(ok(approval));
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('DENIED');
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it('일치하는 보호된 승인과 실제 지점이 있어야 교사를 허용한다', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(ok(teacher)).mockResolvedValueOnce(ok(approved)).mockResolvedValueOnce(ok({ name: { stringValue: '예시 지점' } }));
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('ALLOWED');
        expect(fetcher.mock.calls.map(([url]) => (url as URL).pathname)).toEqual([
            '/v1/projects/demo/databases/(default)/documents/users/uid',
            '/v1/projects/demo/databases/(default)/documents/teacher_approvals/uid',
            '/v1/projects/demo/databases/(default)/documents/academies/academy-a',
        ]);
        expect(fetcher.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer token' });
    });
    it('지점이 삭제되면 기존 승인도 거부한다', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(ok(teacher)).mockResolvedValueOnce(ok(approved)).mockResolvedValueOnce(denied);
        expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('DENIED');
    });
    it('권한 조회 장애를 허용으로 처리하지 않는다', async () => {
        for (const fetcher of [vi.fn().mockRejectedValue(new Error('offline')), vi.fn().mockResolvedValue({ ok: false, status: 503 })]) {
            expect(await checkAccountAccess('uid', 'Bearer token', 'demo', fetcher)).toBe('UNAVAILABLE');
        }
    });
});

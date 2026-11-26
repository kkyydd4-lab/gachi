import { describe, expect, it } from 'vitest';
import { buildStats } from '../components/admin/AcademyOpsTab';
import type { Academy, ConsultationRequest } from '../types';
const request = (id: string, academyId: string, status: 'PENDING' | 'DONE' = 'PENDING') => ({ id, academyId, status, studentUid: id, studentName: id, requestedAt: '2026-10-09' } as ConsultationRequest);
describe('회원 그룹 유무와 무관한 상담 집계', () => {
    it('빈 지점·삭제된 지점 요청을 미배정으로 집계하고 회원 없는 지점의 접수도 빠뜨리지 않는다', () => {
        const stats = buildStats([{ id: 'a', name: 'A' } as Academy], [], [request('1', ''), request('2', 'deleted'), request('3', 'a'), request('4', '', 'DONE')], []);
        expect(stats.find(s => s.academyId === 'UNASSIGNED')?.pendingRequests).toBe(2);
        expect(stats.find(s => s.academyId === 'a')?.pendingRequests).toBe(1);
        expect(stats.reduce((sum, s) => sum + s.pendingRequests, 0)).toBe(3);
    });
});

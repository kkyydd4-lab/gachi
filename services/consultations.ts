import { auth } from './firebase';
import type { ConsultationAcademy, ConsultationInput, ConsultationRequest } from '../types';

async function request<T>(body: object): Promise<T> {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('다시 로그인해주세요.');
    const response = await fetch('/api/consultation', { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '상담 요청을 처리하지 못했습니다.');
    return data as T;
}
export const ConsultationApi = {
    directory: () => request<ConsultationAcademy[]>({ action: 'directory' }),
    status: () => request<ConsultationRequest | null>({ action: 'status' }),
    create: (input: ConsultationInput) => request<ConsultationRequest>({ action: 'create', ...input }),
    assign: (requestId: string, academyId: string, teacherUid: string, expectedAcademyId: string, expectedTeacherUid: string) =>
        request<ConsultationRequest>({ action: 'assign', requestId, academyId, teacherUid, expectedAcademyId, expectedTeacherUid }),
    complete: (requestId: string) => request<ConsultationRequest>({ action: 'complete', requestId }),
};

import { auth } from './firebase';
import type { AssessmentRequest, ServerAssessment } from '../types/assessment';
export class AssessmentRequestError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
async function request(body: AssessmentRequest): Promise<ServerAssessment> {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new AssessmentRequestError(401, '다시 로그인해주세요.');
    const response = await fetch('/api/assessment', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25_000), cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new AssessmentRequestError(response.status, result.error || '평가 요청을 처리하지 못했습니다.');
    return result as ServerAssessment;
}
export const AssessmentService = {
    start: (requestId: string) => request({ action: 'start', requestId }),
    resume: (attemptId: string) => request({ action: 'resume', attemptId }),
    save: (attemptId: string, revision: number, answers: Record<number, number>) => request({ action: 'save', attemptId, revision, answers }),
    submit: (attemptId: string) => request({ action: 'submit', attemptId }),
};

import { auth } from './firebase';
import type { AuthoringCommand, AuthoringState } from '../types/assessmentAuthoring';
async function request(body: AuthoringCommand): Promise<AuthoringState> {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('다시 로그인해주세요.');
    const response = await fetch('/api/assessment-authoring', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000), cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '문항 등록을 완료하지 못했습니다.');
    return result;
}
export const AssessmentAuthoringService = {
    get: (sessionId: string) => request({ action: 'get', sessionId }),
    save: (input: Omit<Extract<AuthoringCommand, { action: 'save' }>, 'action'>) => request({ action: 'save', ...input }),
    approve: (input: Omit<Extract<AuthoringCommand, { action: 'approve' }>, 'action'>) => request({ action: 'approve', ...input }),
    archive: (sessionId: string, expectedHash: string) => request({ action: 'archive', sessionId, expectedHash }),
};

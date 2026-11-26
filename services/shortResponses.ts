import { auth } from './firebase';
import type { ShortResponseCommand, ShortResponseStatus, ShortResponseSubmission, TaskConfiguration } from '../types/shortResponse';
export class ShortResponseRequestError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
async function request<T>(body: ShortResponseCommand): Promise<T> {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new ShortResponseRequestError(401, '다시 로그인해주세요.');
    const response = await fetch('/api/short-response', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25_000), cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new ShortResponseRequestError(response.status, result.error || '서술형 기록을 처리하지 못했습니다.');
    return result as T;
}
export const ShortResponseService = {
    status: (attemptId: string) => request<ShortResponseStatus>({ action: 'status', attemptId }),
    queue: () => request<ShortResponseSubmission[]>({ action: 'queue' }),
    configuration: (sessionId: string) => request<TaskConfiguration>({ action: 'configuration', sessionId }),
    configure: (input: Omit<Extract<ShortResponseCommand, { action: 'configure' }>, 'action'>) => request<TaskConfiguration>({ action: 'configure', ...input }),
    submit: (input: Omit<Extract<ShortResponseCommand, { action: 'submit' }>, 'action'>) => request<ShortResponseStatus>({ action: 'submit', ...input }),
    review: (input: Omit<Extract<ShortResponseCommand, { action: 'review' }>, 'action'>) => request<ShortResponseStatus>({ action: 'review', ...input }),
};

type Access = 'ALLOWED' | 'DENIED' | 'UNAVAILABLE';
type Fields = Record<string, { stringValue?: string; booleanValue?: boolean }>;

/** JWT 검증 이후 호출한다. 클라이언트가 보낸 역할·승인 플래그를 사용하지 않는다. */
export async function checkAccountAccess(uid: string, authorization: string | undefined, projectId: string, fetcher: typeof fetch = fetch): Promise<Access> {
    if (!uid || !authorization?.startsWith('Bearer ')) return 'DENIED';
    const read = async (collection: string, id: string, fields: string[]): Promise<Fields | Access> => {
        const url = new URL(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collection}/${encodeURIComponent(id)}`);
        fields.forEach(field => url.searchParams.append('mask.fieldPaths', field));
        const response = await fetcher(url, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(8000) });
        if ([401, 403, 404].includes(response.status)) return 'DENIED';
        if (!response.ok) return 'UNAVAILABLE';
        return (await response.json()).fields || {};
    };
    try {
        const profile = await read('users', uid, ['role', 'academyId', 'consentScope']);
        if (typeof profile === 'string') return profile;
        const role = profile.role?.stringValue;
        if (role === 'STUDENT') return profile.consentScope?.stringValue === 'DIAGNOSTIC_V1' ? 'DENIED' : 'ALLOWED';
        if (role === 'ADMIN') return 'ALLOWED';
        const academyId = profile.academyId?.stringValue;
        if (role !== 'TEACHER' || !academyId) return 'DENIED';
        const approval = await read('teacher_approvals', uid, ['active', 'academyId']);
        if (typeof approval === 'string') return approval;
        if (approval.active?.booleanValue !== true || approval.academyId?.stringValue !== academyId) return 'DENIED';
        // 지점이 삭제되거나 규칙에서 차단되면 AI도 이용하지 않는다.
        const academy = await read('academies', academyId, ['name']);
        return typeof academy === 'string' ? academy : 'ALLOWED';
    } catch { return 'UNAVAILABLE'; }
}

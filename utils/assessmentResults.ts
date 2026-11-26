import type { TestResult, UserAccount } from '../types/domain';
/** 프로필의 자체 승인 표시를 믿지 않고, 보호된 결과 컬렉션에서 점수를 가져온다. */
export function applyAssessmentResults(user: UserAccount, records: { result: TestResult }[]): UserAccount {
    const verified = records.map(record => ({ ...record.result, verification: 'SERVER' as const })).sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
    const legacy = [...(user.testHistory || []), ...(user.testResult ? [user.testResult] : [])]
        .filter(result => !verified.some(item => item.attemptId === result.attemptId && !!item.attemptId))
        .map(result => ({ ...result, verification: 'LEGACY' as const }));
    const history = [...new Map([...legacy, ...verified].map(result => [result.attemptId || result.generatedAt, result])).values()]
        .sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
    const latest = verified.at(-1);
    if (!latest) return { ...user, testResult: user.testResult ? { ...user.testResult, verification: 'LEGACY' } : undefined, testHistory: history };
    const teacherNote = user.testResult?.attemptId === latest.attemptId ? user.testResult.teacherNote : undefined;
    return { ...user, testResult: { ...latest, ...(teacherNote !== undefined ? { teacherNote } : {}) }, testHistory: history };
}

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Asset, DiagnosticPassage, GradeGroupType, LearningSession, UserAccount } from '../../types/domain.js';
import type { AssessmentRequest, ServerAssessment, DeliveredPassage } from '../../types/assessment.js';
import { scoreAssessment, SCORING_VERSION } from '../../utils/assessment.js';
import { resolveApprovedSession } from '../../utils/assessmentDelivery.js';
import { withoutUndefined } from '../../utils/firestoreData.js';

export class AssessmentError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
export interface PrivateAttempt {
    userId: string; academyId: string; gradeGroup: GradeGroupType; learningSessionId: string;
    userInfo: { grade: string; school: string };
    formVersion: string; scoringVersion: string; startedAt: number; deadlineAt: number;
    passages: DiagnosticPassage[]; answers: Record<number, number>; revision: number;
    status: 'ACTIVE' | 'COMPLETED'; result?: NonNullable<UserAccount['testResult']>;
}
const minutes: Record<GradeGroupType, number> = { '초등 저학년': 20, '초등 중학년': 25, '초등 고학년': 30, '중등': 40 };
export function gradeGroupOf(grade: string): GradeGroupType {
    if (/^초등 [12]학년$/.test(grade)) return '초등 저학년';
    if (/^초등 [34]학년$/.test(grade)) return '초등 중학년';
    if (/^초등 [56]학년$/.test(grade)) return '초등 고학년';
    if (/^중등 [123]학년$/.test(grade)) return '중등';
    throw new AssessmentError(400, '지원하는 학년 정보를 확인해주세요.');
}
export function publicAssessment(attemptId: string, attempt: PrivateAttempt, now: number): ServerAssessment {
    const passages: DeliveredPassage[] = attempt.passages.map(p => ({ assetId: p.assetId, subject: p.subject, title: p.title, content: p.content,
        questions: p.questions.map(q => ({ id: q.id, category: q.category, question: q.question, options: q.options,
            ...(q.type ? { type: q.type } : {}), ...(q.context ? { context: { content: q.context.content, ...(q.context.type ? { type: q.context.type } : {}) } } : {}) })) }));
    return withoutUndefined({ attemptId, learningSessionId: attempt.learningSessionId, gradeGroup: attempt.gradeGroup,
        formVersion: attempt.formVersion, startedAt: attempt.startedAt, deadlineAt: attempt.deadlineAt, serverNow: now,
        passages, answers: attempt.answers, revision: attempt.revision, status: attempt.status,
        ...(attempt.status === 'COMPLETED' ? { result: attempt.result } : {}) });
}
export function validateRequest(body: unknown): AssessmentRequest {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AssessmentError(400, '평가 요청을 확인해주세요.');
    const b = body as Record<string, unknown>;
    const action = b.action;
    const keys = action === 'start' ? ['action', 'requestId'] : action === 'save' ? ['action', 'attemptId', 'revision', 'answers'] : ['action', 'attemptId'];
    if (!['start', 'resume', 'save', 'submit'].includes(String(action)) || Object.keys(b).some(k => !keys.includes(k))) {
        throw new AssessmentError(400, '점수·정답·시험지 변경 요청은 받을 수 없습니다.');
    }
    const id = action === 'start' ? b.requestId : b.attemptId;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(id)) throw new AssessmentError(400, '응시 번호를 확인해주세요.');
    if (action === 'save' && (!Number.isSafeInteger(b.revision) || (b.revision as number) < 0
        || !b.answers || typeof b.answers !== 'object' || Array.isArray(b.answers) || Object.keys(b.answers).length > 300)) {
        throw new AssessmentError(400, '답안 저장 요청을 확인해주세요.');
    }
    return b as unknown as AssessmentRequest;
}
export function validateAnswers(passages: DiagnosticPassage[], answers: Record<number, number>): Record<number, number> {
    const questions = new Map(passages.flatMap(p => p.questions).map(q => [String(q.id), q]));
    const validated: Record<number, number> = {};
    for (const [id, value] of Object.entries(answers)) {
        const q = questions.get(id);
        if (!q || !Number.isInteger(value) || value < 1 || value > q.options.length) throw new AssessmentError(400, '문항 번호나 선택지를 확인해주세요.');
        validated[q.id] = value;
    }
    return validated;
}

/** 모든 읽기·쓰기 판단은 인증 UID와 트랜잭션의 실제 문서를 기준으로 한다. */
export async function executeAssessment(db: Firestore, uid: string, input: AssessmentRequest, clock = Date.now): Promise<ServerAssessment> {
    return db.runTransaction(async tx => {
        const profileRef = db.doc(`users/${uid}`);
        const profileSnap = await tx.get(profileRef);
        if (!profileSnap.exists || profileSnap.data()?.role !== 'STUDENT') throw new AssessmentError(403, '학생 계정으로 평가에 참여해주세요.');
        const profile = profileSnap.data() as UserAccount;
        const stateRef = db.doc(`assessment_states/${uid}`);
        if (input.action === 'start') {
            const stateSnap = await tx.get(stateRef);
            const state = stateSnap.data();
            const requestedRef = db.doc(`assessment_attempts/${input.requestId}`);
            const requested = await tx.get(requestedRef);
            if (requested.exists) {
                const data = requested.data() as PrivateAttempt;
                if (data.userId !== uid) throw new AssessmentError(403, '다른 학생의 응시 번호입니다.');
                return publicAssessment(requested.id, data, clock());
            }
            if (state?.activeAttemptId) {
                const active = await tx.get(db.doc(`assessment_attempts/${state.activeAttemptId}`));
                const data = active.data() as PrivateAttempt | undefined;
                if (data?.userId === uid && data.status === 'ACTIVE' && data.academyId === (profile.academyId || '')) return publicAssessment(active.id, data, clock());
            }
            const gradeGroup = gradeGroupOf(profile.grade);
            const forms = await tx.get(db.collection('learning_sessions').where('gradeGroup', '==', gradeGroup));
            const approved = forms.docs.map(d => ({ ...d.data(), sessionId: d.id } as LearningSession))
                .filter(s => s.status === 'APPROVED').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.sessionId.localeCompare(b.sessionId));
            const used = new Set(state?.usedSessionIds || []);
            const selected = approved.find(s => !used.has(s.sessionId)) || approved[0];
            if (!selected) throw new AssessmentError(409, '이 학년의 승인된 평가가 아직 준비되지 않았습니다.');
            if (!Array.isArray(selected.assetIds) || !selected.assetIds.length || selected.assetIds.length > 20) throw new AssessmentError(409, '승인된 시험지 구성을 확인해주세요.');
            const snapshots = await Promise.all(selected.assetIds.map(id => tx.get(db.doc(`assets/${id}`))));
            const assets = snapshots.filter(s => s.exists).map(s => ({ ...s.data(), assetId: s.id } as Asset));
            let passages: DiagnosticPassage[];
            try { passages = resolveApprovedSession(selected, assets, gradeGroup); }
            catch { throw new AssessmentError(409, '승인된 시험지와 문항 구성을 확인해주세요.'); }
            if (passages.flatMap(p => p.questions).length > 300) throw new AssessmentError(409, '시험지 문항 수를 확인해주세요.');
            if (Buffer.byteLength(JSON.stringify(passages), 'utf8') > 750_000) throw new AssessmentError(409, '시험지 자료의 크기를 확인해주세요.');
            const now = clock();
            const formVersion = createHash('sha256').update(JSON.stringify({ learningSessionId: selected.sessionId, scoringVersion: SCORING_VERSION, passages })).digest('hex');
            const attempt: PrivateAttempt = withoutUndefined({ userId: uid, academyId: profile.academyId || '', gradeGroup,
                userInfo: { grade: profile.grade, school: profile.school || '' },
                learningSessionId: selected.sessionId, formVersion, scoringVersion: SCORING_VERSION, startedAt: now,
                deadlineAt: now + minutes[gradeGroup] * 60_000, passages, answers: {}, revision: 0, status: 'ACTIVE' });
            tx.create(requestedRef, attempt);
            tx.set(stateRef, { activeAttemptId: input.requestId, usedSessionIds: [...used], latestCompletedAt: state?.latestCompletedAt || 0 });
            return publicAssessment(input.requestId, attempt, now);
        }
        const ref = db.doc(`assessment_attempts/${input.attemptId}`);
        const snap = await tx.get(ref);
        if (!snap.exists) throw new AssessmentError(404, '응시 기록을 찾지 못했습니다.');
        const attempt = snap.data() as PrivateAttempt;
        if (attempt.userId !== uid) throw new AssessmentError(403, '다른 학생의 응시 기록입니다.');
        const now = clock();
        if (attempt.status === 'COMPLETED') return publicAssessment(snap.id, attempt, now);
        const stateSnap = await tx.get(stateRef);
        if (stateSnap.data()?.activeAttemptId !== snap.id) throw new AssessmentError(409, '진행 중인 평가가 바뀌었습니다. 서버 기록을 다시 불러와주세요.');
        if (attempt.academyId !== (profile.academyId || '')) throw new AssessmentError(409, '소속이 변경되어 이 평가를 계속할 수 없습니다. 새 평가를 시작해주세요.');
        if (input.action === 'resume') return publicAssessment(snap.id, attempt, now);
        if (input.action === 'save') {
            if (now >= attempt.deadlineAt) throw new AssessmentError(410, '제한 시간이 끝났습니다. 서버에 저장된 답안으로 제출해주세요.');
            const answers = validateAnswers(attempt.passages, input.answers);
            if (JSON.stringify(Object.entries(answers).sort()) === JSON.stringify(Object.entries(attempt.answers).sort())) return publicAssessment(snap.id, attempt, now);
            if (input.revision !== attempt.revision) throw new AssessmentError(409, '다른 창에서 답안이 변경되었습니다. 평가를 다시 불러와 확인해주세요.');
            const next = { ...attempt, answers, revision: attempt.revision + 1 };
            tx.update(ref, { answers, revision: next.revision, answeredAt: now });
            return publicAssessment(snap.id, next, now);
        }
        if (attempt.scoringVersion !== SCORING_VERSION) throw new AssessmentError(409, '이 평가의 채점 버전을 확인할 수 없습니다. 담당자에게 문의해주세요.');
        const completedAt = Math.max(now, (stateSnap.data()?.latestCompletedAt || 0) + 1);
        const computed = scoreAssessment(attempt.passages, attempt.answers, snap.id, attempt.learningSessionId);
        const result = withoutUndefined({ ...computed, generatedAt: new Date(completedAt).toISOString(), formVersion: attempt.formVersion,
            gradeAtStart: attempt.userInfo.grade, gradeGroup: attempt.gradeGroup,
            verifiedAt: new Date(completedAt).toISOString() });
        const next: PrivateAttempt = { ...attempt, status: 'COMPLETED', result };
        tx.update(ref, { status: 'COMPLETED', result, completedAt });
        tx.create(db.doc(`assessment_results/${snap.id}`), { userId: uid, academyId: attempt.academyId, result, completedAt });
        tx.update(profileRef, { testResult: result });
        const used = [...new Set([...(stateSnap.data()?.usedSessionIds || []), attempt.learningSessionId])];
        tx.set(stateRef, { activeAttemptId: '', usedSessionIds: used, latestCompletedAt: completedAt });
        const categoryScores = Object.fromEntries(result.competencies.map(c => [c.label, { correct: c.correct, total: c.total, rate: c.score }]));
        tx.create(db.doc(`test_sessions/${snap.id}`), { sessionId: snap.id, userId: uid,
            userInfo: attempt.userInfo, learningSessionId: attempt.learningSessionId,
            formVersion: attempt.formVersion, scoringVersion: attempt.scoringVersion, assetIds: attempt.passages.map(p => p.assetId),
            summary: { totalScore: result.totalScore, totalQuestions: result.responseSummary!.total, correctCount: result.responseSummary!.correct,
                startedAt: new Date(attempt.startedAt).toISOString(), completedAt: result.generatedAt,
                durationSec: Math.max(0, Math.round((Math.min(now, attempt.deadlineAt) - attempt.startedAt) / 1000)), categoryScores },
            questionLogs: attempt.passages.flatMap(p => p.questions).map(q => ({ questionId: q.id, category: q.category,
                userChoice: attempt.answers[q.id] ?? null, isCorrect: attempt.answers[q.id] === q.answer, timeSpent: null, timestamp: result.generatedAt })) });
        return publicAssessment(snap.id, next, now);
    });
}

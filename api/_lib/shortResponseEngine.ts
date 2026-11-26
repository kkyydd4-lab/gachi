import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { Asset, LearningSession, UserAccount } from '../../types/domain.js';
import type { ShortResponseCommand, ShortResponseTask, ShortResponseSubmission, ShortResponseStatus, TaskConfiguration, ResponseCriterionReview } from '../../types/shortResponse.js';
import type { PrivateAttempt } from './assessmentEngine.js';
import { resolveApprovedSession } from '../../utils/assessmentDelivery.js';
import { RESPONSE_RUBRIC, RESPONSE_RUBRIC_VERSION, RESPONSE_HELP, RESPONSE_JUDGMENTS } from '../../data/shortResponseRubric.js';

export class ShortResponseError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
const fail = (status: number, message: string): never => { throw new ShortResponseError(status, message); };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const responseSource = (p: { assetId?: string; title: string; content: string }) => {
    const source = { assetId: p.assetId || '', title: p.title, content: p.content };
    return { ...source, hash: hash(source) };
};
const id = (value: unknown) => typeof value === 'string' && /^[\w-]{1,128}$/.test(value) ? value : fail(400, '평가 또는 차시 번호를 확인해주세요.');
const text = (value: unknown, label: string, max = 1500, min = 1) => {
    if (typeof value !== 'string' || value.trim().length < min || value.length > max) return fail(400, `${label}을 확인해주세요.`);
    return value.trim();
};
export function validateShortResponse(value: unknown): ShortResponseCommand {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(400, '서술형 요청을 확인해주세요.');
    const b = value as Record<string, unknown>;
    const fields: Record<string, string[]> = {
        status: ['action', 'attemptId'], queue: ['action'], configuration: ['action', 'sessionId'],
        configure: ['action', 'sessionId', 'expectedVersion', 'assetId', 'sourceHash', 'prompt', 'expectedUnderstanding', 'evidenceExamples', 'fullExample', 'partialExample', 'reviewed'],
        submit: ['action', 'attemptId', 'taskVersion', 'text', 'help'], review: ['action', 'attemptId', 'expectedRevision', 'criteria', 'comment'],
    };
    const keys = fields[String(b.action)];
    if (!keys || Object.keys(b).some(key => !keys.includes(key))) return fail(400, '서술형 요청에 허용되지 않은 정보가 있습니다.');
    if (b.action === 'queue') return { action: 'queue' };
    if (b.action === 'configuration') return { action: 'configuration', sessionId: id(b.sessionId) };
    if (b.action === 'status') return { action: 'status', attemptId: id(b.attemptId) };
    if (b.action === 'submit') {
        if (typeof b.help !== 'string' || !Object.hasOwn(RESPONSE_HELP, b.help)) return fail(400, '도움 여부를 선택해주세요.');
        return { action: 'submit', attemptId: id(b.attemptId), taskVersion: text(b.taskVersion, '과제 버전', 64, 64), text: text(b.text, '답변'), help: b.help as any };
    }
    if (b.action === 'review') {
        if (!Number.isInteger(b.expectedRevision) || b.expectedRevision !== 0 || !Array.isArray(b.criteria) || b.criteria.length !== RESPONSE_RUBRIC.length) return fail(400, '확인 기준과 기록 버전을 확인해주세요.');
        const criteria: ResponseCriterionReview[] = b.criteria.map(c => {
            if (!c || typeof c !== 'object' || Object.keys(c).some(k => !['criterion', 'judgment', 'studentEvidence'].includes(k))
                || !RESPONSE_RUBRIC.some(r => r.criterion === c.criterion) || !Object.hasOwn(RESPONSE_JUDGMENTS, c.judgment)
                || typeof c.studentEvidence !== 'string' || c.studentEvidence.length > 1500) return fail(400, '기준별 확인과 답변 인용을 확인해주세요.');
            return { criterion: c.criterion, judgment: c.judgment, studentEvidence: c.studentEvidence.trim() };
        });
        if (new Set(criteria.map(c => c.criterion)).size !== RESPONSE_RUBRIC.length) return fail(400, '각 확인 기준을 한 번씩 기록해주세요.');
        return { action: 'review', attemptId: id(b.attemptId), expectedRevision: 0, criteria, comment: text(b.comment, '교사 의견') };
    }
    if (b.reviewed !== true || typeof b.expectedVersion !== 'string' || b.expectedVersion.length > 64
        || !Array.isArray(b.evidenceExamples) || b.evidenceExamples.length < 2 || b.evidenceExamples.length > 5) return fail(400, '과제 검토와 근거 두 가지 이상을 확인해주세요.');
    const prompt = text(b.prompt, '질문', 1500, 10);
    if (!/근거/.test(prompt) || !/두|둘|2/.test(prompt)) return fail(400, '지문 근거 두 가지를 설명하도록 질문해주세요.');
    return { action: 'configure', sessionId: id(b.sessionId), expectedVersion: b.expectedVersion, assetId: id(b.assetId), sourceHash: text(b.sourceHash, '지문 버전', 64, 64),
        prompt, expectedUnderstanding: text(b.expectedUnderstanding, '확인할 내용'), evidenceExamples: b.evidenceExamples.map(e => text(e, '지문 근거', 500)),
        fullExample: text(b.fullExample, '확인 예시'), partialExample: text(b.partialExample, '부분 확인 예시'), reviewed: true };
}
async function staff(db: Firestore, tx: Transaction, uid: string, actor: UserAccount, academyId?: string): Promise<boolean> {
    if (actor.role === 'ADMIN') return true;
    const academy = actor.academyId || '';
    if (actor.role !== 'TEACHER' || !academy || (academyId !== undefined && academy !== academyId)) return false;
    const [approval, branch] = await Promise.all([tx.get(db.doc(`teacher_approvals/${uid}`)), tx.get(db.doc(`academies/${academy}`))]);
    return branch.exists && approval.data()?.active === true && approval.data()?.academyId === academy;
}
async function configuration(db: Firestore, tx: Transaction, sessionId: string): Promise<TaskConfiguration> {
    const [form, configured] = await Promise.all([tx.get(db.doc(`learning_sessions/${sessionId}`)), tx.get(db.doc(`short_response_tasks/${sessionId}`))]);
    const data = form.data() as LearningSession | undefined;
    if (!data || data.status !== 'APPROVED' || data.gradeGroup !== '초등 중학년' || !Array.isArray(data.assetIds) || data.assetIds.length > 20) return fail(409, '승인된 초3·4 차시에서 서술형을 설정해주세요.');
    const assets = await Promise.all(data.assetIds.map(a => tx.get(db.doc(`assets/${id(a)}`))));
    let passages;
    try { passages = resolveApprovedSession(data, assets.filter(a => a.exists).map(a => ({ ...a.data(), assetId: a.id } as Asset)), '초등 중학년'); }
    catch { return fail(409, '승인된 지문과 문항 구성을 확인해주세요.'); }
    return { task: configured.exists ? configured.data() as ShortResponseTask : null, sources: passages.map(responseSource) };
}
const publicTask = (task: ShortResponseTask) => ({ version: task.version, source: task.source, prompt: task.prompt, rubricVersion: task.rubricVersion });
function publicStatus(task: ShortResponseTask | null, submission: ShortResponseSubmission | null, reason?: string): ShortResponseStatus {
    return { task: task ? publicTask(task) : null, submission: submission ? { ...submission, task: publicTask(submission.task) } : null,
        ...(reason ? { unavailableReason: reason } : {}) };
}

export async function executeShortResponse(db: Firestore, uid: string, command: ShortResponseCommand, clock = Date.now): Promise<ShortResponseStatus | TaskConfiguration | ShortResponseSubmission[]> {
    return db.runTransaction(async tx => {
        const actorSnap = await tx.get(db.doc(`users/${uid}`));
        if (!actorSnap.exists) return fail(403, '계정 이용 권한을 확인해주세요.');
        const actor = actorSnap.data() as UserAccount;
        const now = new Date(clock()).toISOString();
        if (command.action === 'configure' || command.action === 'configuration') {
            if (actor.role !== 'ADMIN') return fail(403, '본부에서 검토한 과제만 연결할 수 있습니다.');
            const current = await configuration(db, tx, command.sessionId);
            if (command.action === 'configuration') return current;
            const managedForm = await tx.get(db.doc(`learning_sessions/${command.sessionId}`));
            if (managedForm.data()?.authoringVersion) return fail(409, '새 형식의 서술형은 평가 원본과 함께 검토합니다. 원본 편집·검토에서 새 버전으로 수정해주세요.');
            if ((current.task?.version || '') !== command.expectedVersion) return fail(409, '다른 담당자가 과제를 변경했습니다. 다시 불러와주세요.');
            const source = current.sources.find(s => s.assetId === command.assetId && s.hash === command.sourceHash);
            if (!source) return fail(409, '지문이 변경되었습니다. 원문과 질문을 다시 검토해주세요.');
            if (new Set(command.evidenceExamples).size < 2 || !command.evidenceExamples.every(e => source.content.includes(e))) return fail(400, '서로 다른 근거 두 가지를 지문에서 그대로 인용해주세요.');
            const content = { sessionId: command.sessionId, source, prompt: command.prompt, expectedUnderstanding: command.expectedUnderstanding,
                evidenceExamples: command.evidenceExamples, fullExample: command.fullExample, partialExample: command.partialExample, rubricVersion: RESPONSE_RUBRIC_VERSION };
            const task: ShortResponseTask = { ...content, version: hash(content), approvedBy: uid, approvedName: actor.name || '', approvedAt: now };
            tx.set(db.doc(`short_response_tasks/${command.sessionId}`), task);
            return { task, sources: current.sources };
        }
        if (command.action === 'queue') {
            if (!await staff(db, tx, uid, actor)) return fail(403, '승인된 교사 또는 본부에서 확인해주세요.');
            let query = db.collection('assessment_short_responses').where('revision', '==', 0);
            if (actor.role !== 'ADMIN') query = query.where('academyId', '==', actor.academyId);
            const snaps = await tx.get(query.limit(100));
            const rows = snaps.docs.map(s => s.data() as ShortResponseSubmission);
            if (actor.role === 'ADMIN') return rows.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
            const students = await Promise.all(rows.map(r => tx.get(db.doc(`users/${r.studentUid}`))));
            return rows.filter((r, i) => students[i].data()?.role === 'STUDENT' && students[i].data()?.academyId === r.academyId).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
        }
        const [attemptSnap, submissionSnap] = await Promise.all([
            tx.get(db.doc(`assessment_attempts/${command.attemptId}`)), tx.get(db.doc(`assessment_short_responses/${command.attemptId}`)),
        ]);
        const attempt = attemptSnap.data() as PrivateAttempt | undefined;
        if (!attempt || attempt.status !== 'COMPLETED') return fail(409, '객관식 결과를 먼저 확인한 뒤 답변할 수 있습니다.');
        const submission = submissionSnap.exists ? submissionSnap.data() as ShortResponseSubmission : null;
        const own = actor.role === 'STUDENT' && attempt.userId === uid;
        if (!own) {
            if (!await staff(db, tx, uid, actor, attempt.academyId)) return fail(403, '이 학생의 서술형을 확인할 권한이 없습니다.');
            const student = await tx.get(db.doc(`users/${attempt.userId}`));
            if (actor.role !== 'ADMIN' && (student.data()?.role !== 'STUDENT' || student.data()?.academyId !== attempt.academyId)) return fail(403, '학생의 현재 소속을 확인해주세요.');
        }
        if (command.action === 'review') {
            if (own || !submission) return fail(403, '교사 확인 권한과 제출된 답변을 확인해주세요.');
            // 학생 역할에 대한 자기 응답 판정은 허용하지 않는다.
            if (!await staff(db, tx, uid, actor, submission.academyId)) return fail(403, '교사 확인 권한을 확인해주세요.');
            for (const criterion of command.criteria) {
                if (criterion.judgment !== 'UNOBSERVED' && (!criterion.studentEvidence || !submission.text.includes(criterion.studentEvidence))) return fail(400, '확인 또는 부분 확인의 근거는 학생 답변에서 그대로 인용해주세요.');
                if (criterion.studentEvidence && !submission.text.includes(criterion.studentEvidence)) return fail(400, '인용한 내용이 학생 답변에 없습니다.');
            }
            const criteria = RESPONSE_RUBRIC.map(r => command.criteria.find(c => c.criterion === r.criterion)!);
            if (submission.review) {
                if (submission.review.teacherUid === uid && submission.review.comment === command.comment && JSON.stringify(submission.review.criteria) === JSON.stringify(criteria)) return publicStatus(submission.task, submission);
                return fail(409, '이미 교사가 확인한 답변입니다. 최신 기록을 불러와주세요.');
            }
            if (submission.revision !== command.expectedRevision || submission.task.rubricVersion !== RESPONSE_RUBRIC_VERSION) return fail(409, '답변 또는 확인 기준이 변경되었습니다.');
            const confirmed: ShortResponseSubmission = { ...submission, revision: 1,
                review: { criteria, comment: command.comment, teacherUid: uid, teacherName: actor.name || '', confirmedAt: now } };
            tx.set(submissionSnap.ref, confirmed);
            return publicStatus(confirmed.task, confirmed);
        }
        if (submission) {
            if (command.action === 'submit' && (!own || submission.task.version !== command.taskVersion || submission.text !== command.text || submission.help !== command.help)) return fail(409, '이미 제출한 원문을 변경할 수 없습니다. 저장된 답변을 확인해주세요.');
            return publicStatus(submission.task, submission);
        }
        const [configured, form] = await Promise.all([tx.get(db.doc(`short_response_tasks/${attempt.learningSessionId}`)), tx.get(db.doc(`learning_sessions/${attempt.learningSessionId}`))]);
        const task = configured.exists ? configured.data() as ShortResponseTask : null;
        const matching = task && form.data()?.status === 'APPROVED' && attempt.gradeGroup === '초등 중학년' && task.rubricVersion === RESPONSE_RUBRIC_VERSION
            && attempt.passages.some(p => responseSource(p).hash === task.source.hash);
        if (!matching) {
            if (command.action === 'submit') return fail(409, '이 시험지에 연결된 검토 과제가 없습니다. 결과는 계속 볼 수 있습니다.');
            return publicStatus(null, null, '이 평가에는 검토된 추가 과제가 아직 연결되지 않았습니다. 객관식 결과는 그대로 확인할 수 있습니다.');
        }
        if (command.action === 'status') return publicStatus(task, null);
        if (!own) return fail(403, '본인의 답변만 제출할 수 있습니다.');
        if ((actor.academyId || '') !== attempt.academyId) return fail(409, '소속이 변경되어 답변을 제출할 수 없습니다.');
        if (command.taskVersion !== task.version) return fail(409, '추가 과제가 변경되었습니다. 질문을 다시 확인해주세요.');
        const created: ShortResponseSubmission = { attemptId: command.attemptId, studentUid: uid, studentName: actor.name || '', academyId: attempt.academyId,
            grade: attempt.userInfo.grade, task, text: command.text, help: command.help, phase: 'AFTER_CHOICE_RESULT', submittedAt: now, revision: 0 };
        tx.create(submissionSnap.ref, created);
        return publicStatus(task, created);
    });
}

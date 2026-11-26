import { createHash } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { Asset, LearningSession } from '../../types/domain.js';
import { AUTHORING_VERSION, type AuthoringCommand, type AuthoringState } from '../../types/assessmentAuthoring.js';
import { inspectAssessmentPackage } from '../../utils/assessmentAuthoring.js';
import { responseSource } from './shortResponseEngine.js';
import { RESPONSE_RUBRIC_VERSION } from '../../data/shortResponseRubric.js';
export class AuthoringError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (status: number, message: string): never => { throw new AuthoringError(status, message); };
const ordered = (value: any): any => Array.isArray(value) ? value.map(ordered)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(ordered(value))).digest('hex');
const id = (value: unknown, empty = false) => typeof value === 'string' && ((empty && value === '') || /^[\w-]{1,100}$/.test(value)) ? value : fail(400, '평가 식별자를 확인해주세요.');
export function validateAuthoringCommand(input: unknown): AuthoringCommand {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, '문항 등록 요청을 확인해주세요.');
    const b = input as Record<string, unknown>;
    const keys: Record<string, string[]> = { get: ['action', 'sessionId'], save: ['action', 'requestId', 'package', 'baseSessionId'],
        approve: ['action', 'sessionId', 'expectedHash', 'passageChecks', 'questionChecks', 'shortResponseChecked', 'warningsChecked'], archive: ['action', 'sessionId', 'expectedHash'] };
    if (!Object.hasOwn(keys, String(b.action)) || Object.keys(b).some(key => !keys[String(b.action)].includes(key))) return fail(400, '등록 요청에 허용하지 않는 항목이 있습니다.');
    if (b.action === 'get') return { action: 'get', sessionId: id(b.sessionId) };
    if (b.action === 'save') {
        const inspection = inspectAssessmentPackage(b.package);
        if (!inspection.value || inspection.errors.length || JSON.stringify(inspection.value).length > 250000) return fail(400, inspection.errors[0] || '입력 파일이 너무 큽니다.');
        return { action: 'save', requestId: id(b.requestId), package: inspection.value, baseSessionId: id(b.baseSessionId, true) };
    }
    if (typeof b.expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(b.expectedHash)) return fail(400, '검토한 원본 버전을 확인해주세요.');
    if (b.action === 'archive') return { action: 'archive', sessionId: id(b.sessionId), expectedHash: b.expectedHash };
    if (!Array.isArray(b.passageChecks) || b.passageChecks.length > 6 || b.passageChecks.some(v => typeof v !== 'boolean')
        || !Array.isArray(b.questionChecks) || b.questionChecks.length > 100 || b.questionChecks.some(v => typeof v !== 'boolean')
        || typeof b.shortResponseChecked !== 'boolean' || b.warningsChecked !== true) return fail(400, '검토 확인 항목을 확인해주세요.');
    return { action: 'approve', sessionId: id(b.sessionId), expectedHash: b.expectedHash,
        passageChecks: b.passageChecks as boolean[], questionChecks: b.questionChecks as boolean[], shortResponseChecked: b.shortResponseChecked, warningsChecked: true };
}
const assetsFor = (value: AuthoringState['package'], sessionId: string, now: string): Asset[] => value.passages.map((p, index) => ({
    assetId: `${sessionId}_p${index + 1}`, gradeGroup: value.gradeGroup, subject: p.subject, title: p.title, content: p.content,
    questions: p.questions.map((q, qi) => ({ ...q, id: qi + 1 })), status: 'CANDIDATE', createdAt: now,
    authoringVersion: AUTHORING_VERSION, sourceSessionId: sessionId,
}));
async function state(tx: Transaction, db: Firestore, sessionId: string): Promise<AuthoringState> {
    const snap = await tx.get(db.doc(`learning_sessions/${sessionId}`));
    if (!snap.exists) return fail(404, '평가를 찾을 수 없습니다.');
    const data = snap.data()!;
    if (data.authoringVersion !== AUTHORING_VERSION || !data.authoredPackage) return fail(400, '이 평가는 기존 방식의 자료입니다. 새 등록 형식의 초안으로 준비해주세요.');
    const inspection = inspectAssessmentPackage(data.authoredPackage);
    if (!inspection.value || inspection.errors.length || hash(inspection.value) !== data.contentHash) return fail(409, '원본 내용이 변경되었거나 검사에 통과하지 못했습니다. 새 검토본을 준비해주세요.');
    return { session: { ...data, sessionId } as LearningSession, package: inspection.value, contentHash: data.contentHash, baseSessionId: data.baseSessionId || '' };
}
/** 초안 저장·검토 승인·새 버전은 실제 본부 계정만 처리하며 한 트랜잭션으로 확정한다. */
export async function executeAuthoring(db: Firestore, uid: string, command: AuthoringCommand, clock = () => new Date().toISOString()): Promise<AuthoringState> {
    return db.runTransaction(async tx => {
        const actor = await tx.get(db.doc(`users/${uid}`));
        if (actor.data()?.role !== 'ADMIN') return fail(403, '문항 등록과 승인은 본부 계정만 이용할 수 있습니다.');
        const now = clock();
        if (command.action === 'save') {
            // 내부 호출에서도 클라이언트 검사 결과를 믿지 않는다.
            const inspected = inspectAssessmentPackage(command.package);
            if (!inspected.value || inspected.errors.length) return fail(400, inspected.errors[0] || '문항 내용을 확인해주세요.');
            const contentHash = hash(inspected.value), sessionId = `gpt_${command.requestId}`;
            const request = await tx.get(db.doc(`assessment_authoring_requests/${command.requestId}`));
            if (request.exists) {
                if (request.data()?.createdBy !== uid || request.data()?.contentHash !== contentHash || request.data()?.baseSessionId !== command.baseSessionId) return fail(409, '다른 내용으로 처리된 등록 요청입니다. 새 요청으로 저장해주세요.');
                return state(tx, db, sessionId);
            }
            const existing = await tx.get(db.doc(`learning_sessions/${sessionId}`));
            if (existing.exists) return fail(409, '이미 사용한 평가 번호입니다.');
            let baseHash = '';
            if (command.baseSessionId) {
                const base = await state(tx, db, command.baseSessionId);
                if (base.session.status === 'ARCHIVED' || base.package.gradeGroup !== inspected.value.gradeGroup) return fail(409, '반려된 평가이거나 대상 학년이 다른 원본입니다.');
                baseHash = base.contentHash;
            }
            const assets = assetsFor(inspected.value, sessionId, now);
            const session: LearningSession = { sessionId, gradeGroup: inspected.value.gradeGroup, title: inspected.value.title,
                assetIds: assets.map(a => a.assetId), status: 'DRAFT', createdAt: now, authoringVersion: AUTHORING_VERSION, contentHash };
            tx.create(db.doc(`learning_sessions/${sessionId}`), { ...session, authoredPackage: inspected.value,
                createdBy: uid, createdName: actor.data()?.name || '', baseSessionId: command.baseSessionId, baseHash });
            assets.forEach(asset => tx.create(db.doc(`assets/${asset.assetId}`), asset));
            tx.create(db.doc(`assessment_authoring_requests/${command.requestId}`), { sessionId, contentHash, createdBy: uid, baseSessionId: command.baseSessionId });
            return { session, package: inspected.value, contentHash, baseSessionId: command.baseSessionId };
        }
        const current = await state(tx, db, command.sessionId);
        if (command.action === 'get') return current;
        if (command.expectedHash !== current.contentHash) return fail(409, '검토한 원본 버전이 다릅니다. 다시 불러와주세요.');
        const expectedAssets = assetsFor(current.package, command.sessionId, current.session.createdAt);
        const actualAssets = await tx.getAll(...expectedAssets.map(a => db.doc(`assets/${a.assetId}`)));
        if (current.session.assetIds.join('|') !== expectedAssets.map(a => a.assetId).join('|') || actualAssets.some((a, index) => {
            if (!a.exists) return true;
            const { status: _status, ...expected } = expectedAssets[index];
            const { status: _actualStatus, ...actual } = a.data()!;
            return hash(expected) !== hash(actual);
        })) return fail(409, '연결된 지문이 원본과 다릅니다. 다시 검토해주세요.');
        if (command.action === 'archive') {
            if (current.session.status === 'ARCHIVED') return current;
            tx.update(db.doc(`learning_sessions/${command.sessionId}`), { status: 'ARCHIVED', archivedBy: uid, archivedAt: now });
            actualAssets.forEach(a => tx.update(a.ref, { status: 'REJECTED' }));
            return { ...current, session: { ...current.session, status: 'ARCHIVED' } };
        }
        const questionCount = current.package.passages.reduce((count, p) => count + p.questions.length, 0);
        if (command.passageChecks.length !== current.package.passages.length || command.passageChecks.some(v => !v)
            || command.questionChecks.length !== questionCount || command.questionChecks.some(v => !v)
            || (current.package.shortResponse && !command.shortResponseChecked) || !command.warningsChecked) return fail(400, '모든 지문·문항과 추가 서술형의 검토를 확인해주세요.');
        if (current.session.status === 'APPROVED') return current;
        if (current.session.status !== 'DRAFT') return fail(409, '반려된 평가는 새 검토본으로 준비해주세요.');
        const formSnap = await tx.get(db.doc(`learning_sessions/${command.sessionId}`));
        if (current.baseSessionId) {
            const base = await state(tx, db, current.baseSessionId);
            if (base.contentHash !== formSnap.data()?.baseHash || base.session.status === 'ARCHIVED') return fail(409, '수정 대상 원본이 변경되었거나 다른 버전으로 교체되었습니다.');
        }
        // 서술형도 같은 원본과 같은 승인 시점에 연결한다. 객관식 점수와 분리한다.
        if (current.package.shortResponse) {
            const s = current.package.shortResponse, source = responseSource(expectedAssets[s.passageIndex - 1]);
            const { passageIndex: _index, ...fields } = s;
            const content = { sessionId: command.sessionId, source, ...fields, rubricVersion: RESPONSE_RUBRIC_VERSION };
            tx.create(db.doc(`short_response_tasks/${command.sessionId}`), { ...content, version: hash(content), approvedBy: uid, approvedName: actor.data()?.name || '', approvedAt: now });
        }
        tx.update(db.doc(`learning_sessions/${command.sessionId}`), { status: 'APPROVED', approvedBy: uid, approvedName: actor.data()?.name || '', approvedAt: now,
            reviewRecord: { contentHash: current.contentHash, passageChecks: command.passageChecks, questionChecks: command.questionChecks, shortResponseChecked: command.shortResponseChecked, warningsChecked: true } });
        actualAssets.forEach(a => tx.update(a.ref, { status: 'APPROVED' }));
        if (current.baseSessionId) tx.update(db.doc(`learning_sessions/${current.baseSessionId}`), { status: 'ARCHIVED', replacedBy: command.sessionId, archivedBy: uid, archivedAt: now });
        return { ...current, session: { ...current.session, status: 'APPROVED' } };
    });
}

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteApp, getApp } from 'firebase-admin/app';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, setLogLevel } from 'firebase/firestore';
import { adminFirestore } from '../../api/_lib/adminFirestore.js';
import { AuthoringError, executeAuthoring, validateAuthoringCommand } from '../../api/_lib/assessmentAuthoringEngine.js';
import { AssessmentError, executeAssessment } from '../../api/_lib/assessmentEngine.js';
import { ShortResponseError, executeShortResponse, validateShortResponse } from '../../api/_lib/shortResponseEngine.js';
import { authored, withShort } from '../assessmentAuthoringFixtures.js';
import type { AssessmentPackage, AuthoringState } from '../../types/assessmentAuthoring.js';
setLogLevel('silent');
const projectId = 'demo-gachi-security';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8095') throw new Error('로컬 검사 전용입니다.');
const db = adminFirestore(projectId);
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>;
const now = '2026-10-10T00:00:00Z';
const run = async (uid: string, input: object) => executeAuthoring(db, uid, validateAuthoringCommand(input), () => now);
const rejected = (code: number) => (error: unknown) => error instanceof AuthoringError && error.status === code;
const save = (requestId = 'initial', value: AssessmentPackage = authored(), baseSessionId = '') => run('admin', { action: 'save', requestId, package: value, baseSessionId });
const approveCommand = (s: AuthoringState) => ({ action: 'approve', sessionId: s.session.sessionId, expectedHash: s.contentHash,
    passageChecks: s.package.passages.map(() => true), questionChecks: s.package.passages.flatMap(p => p.questions.map(() => true)), shortResponseChecked: !!s.package.shortResponse, warningsChecked: true });
const approve = (s: AuthoringState) => run('admin', approveCommand(s));
before(async () => { env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8095, rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); await db.terminate(); await deleteApp(getApp(`assessment-${projectId}`)); });
beforeEach(async () => {
    await env.clearFirestore();
    const batch = db.batch(); batch.set(db.doc('users/admin'), { role: 'ADMIN', name: '본부' });
    batch.set(db.doc('users/teacher'), { role: 'TEACHER', name: '교사', academyId: 'academy' });
    batch.set(db.doc('academies/academy'), { name: '예시 지점' }); batch.set(db.doc('teacher_approvals/teacher'), { active: true, academyId: 'academy' });
    for (const uid of ['student', 'student-new']) batch.set(db.doc(`users/${uid}`), { role: 'STUDENT', grade: '초등 3학년', name: uid, academyId: '' });
    await batch.commit();
});
describe('GPT 초안 등록·승인·수정본의 실제 서버 처리', () => {
    it('실제 본부 계정만 가져오기·승인·조회·반려할 수 있다', async () => {
        const s = await save();
        for (const uid of ['teacher', 'student', 'missing']) for (const command of [
            { action: 'save', requestId: `request-${uid}`, package: authored(), baseSessionId: '' },
            { action: 'get', sessionId: s.session.sessionId }, approveCommand(s),
            { action: 'archive', sessionId: s.session.sessionId, expectedHash: s.contentHash },
        ]) await assert.rejects(run(uid, command), rejected(403));
    });
    it('검토 대기로만 저장하고 JSON 필드 순서가 바뀌어도 같은 요청을 중복 생성하지 않는다', async () => {
        const s = await save(); assert.equal(s.session.status, 'DRAFT');
        assert.equal((await db.doc(`assets/${s.session.assetIds[0]}`).get()).data()!.status, 'CANDIDATE');
        const reverse = (value: any): any => Array.isArray(value) ? value.map(reverse) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).reverse().map(key => [key, reverse(value[key])])) : value;
        const retry = await save('initial', reverse(authored())); assert.equal(retry.contentHash, s.contentHash);
        assert.equal((await db.collection('learning_sessions').get()).size, 1); assert.equal((await db.collection('assets').get()).size, 1);
        await assert.rejects(save('initial', { ...authored(), title: '다른 내용' }), rejected(409));
        await assert.rejects(executeAssessment(db, 'student', { action: 'start', requestId: 'authoring_attempt_001' }), e => e instanceof AssessmentError && e.status === 409);
    });
    it('지문·문항·서술형 확인과 검토 원본 버전이 모두 맞아야 승인한다', async () => {
        const s = await save('initial', withShort()), command = approveCommand(s);
        for (const patch of [{ passageChecks: [false] }, { questionChecks: [] }, { shortResponseChecked: false }, { warningsChecked: false }]) {
            await assert.rejects(run('admin', { ...command, ...patch }), rejected(400));
        }
        await assert.rejects(run('admin', { ...command, expectedHash: 'b'.repeat(64) }), rejected(409));
        assert.equal((await db.doc(`learning_sessions/${s.session.sessionId}`).get()).data()!.status, 'DRAFT');
        assert.equal((await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).exists, false);
    });
    it('연결 지문 누락·내용 변경은 승인하지 않는다', async () => {
        const s = await save(); await db.doc(`assets/${s.session.assetIds[0]}`).update({ content: '바뀐 내용' }); await assert.rejects(approve(s), rejected(409));
        await db.doc(`assets/${s.session.assetIds[0]}`).delete(); await assert.rejects(approve(s), rejected(409));
    });
    it('승인 시 지문·평가·서술형과 검토자 기록을 함께 확정하고 재시도는 그대로 반환한다', async () => {
        const s = await save('initial', withShort()), result = await approve(s);
        assert.equal(result.session.status, 'APPROVED');
        const stored = (await db.doc(`learning_sessions/${s.session.sessionId}`).get()).data()!;
        assert.equal(stored.approvedBy, 'admin'); assert.equal(stored.approvedName, '본부'); assert.equal(stored.approvedAt, now);
        assert.equal(stored.reviewRecord.contentHash, s.contentHash);
        const task = (await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).data()!;
        assert.equal(task.source.content, s.package.passages[0].content); assert.equal(task.source.assetId, s.session.assetIds[0]);
        assert.equal((await db.doc(`assets/${s.session.assetIds[0]}`).get()).data()!.status, 'APPROVED');
        await approve(s); assert.equal((await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).data()!.approvedAt, now);
        const delivered = await executeAssessment(db, 'student', { action: 'start', requestId: 'authoring_attempt_001' });
        for (const privateField of ['optionRationales', 'categoryReason', 'evidenceQuotes', 'rationale', '"answer":', 'fullExample']) assert.equal(JSON.stringify(delivered).includes(privateField), false);
    });
    it('새 버전 승인까지 기존 평가는 유지하며 이전 응시·결과 원본은 보존한다', async () => {
        const original = await approve(await save());
        const started = await executeAssessment(db, 'student', { action: 'start', requestId: 'authoring_attempt_001' });
        const edited = authored(); edited.passages[0].content += ' 정리한 뒤 모두 함께 기뻐했습니다.';
        const revision = await save('revision', edited, original.session.sessionId);
        assert.equal((await db.doc(`learning_sessions/${original.session.sessionId}`).get()).data()!.status, 'APPROVED');
        await approve(revision); assert.equal((await db.doc(`learning_sessions/${original.session.sessionId}`).get()).data()!.status, 'ARCHIVED');
        const restored = await executeAssessment(db, 'student', { action: 'resume', attemptId: started.attemptId });
        assert.equal(restored.formVersion, started.formVersion); assert.equal(restored.passages[0].content, original.package.passages[0].content);
        await executeAssessment(db, 'student', { action: 'save', attemptId: started.attemptId, revision: 0, answers: { 1: 1 } });
        const submitted = await executeAssessment(db, 'student', { action: 'submit', attemptId: started.attemptId });
        assert.equal(submitted.result!.responseEvidence!.sources[0].content, original.package.passages[0].content);
        const fresh = await executeAssessment(db, 'student-new', { action: 'start', requestId: 'authoring_attempt_002' });
        assert.equal(fresh.learningSessionId, revision.session.sessionId); assert.equal(fresh.passages[0].content, edited.passages[0].content);
    });
    it('동일 원본의 두 수정본을 동시에 승인하면 한 버전만 교체한다', async () => {
        const original = await approve(await save());
        const a = await save('revision-a', { ...authored(), title: '수정 A' }, original.session.sessionId);
        const b = await save('revision-b', { ...authored(), title: '수정 B' }, original.session.sessionId);
        const results = await Promise.allSettled([approve(a), approve(b)]); assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
        const failure = results.find(r => r.status === 'rejected') as PromiseRejectedResult; assert.equal(failure.reason.status, 409);
        assert.equal((await db.collection('learning_sessions').where('status', '==', 'APPROVED').get()).size, 1);
    });
    it('초안 저장이나 승인 도중 실패하면 일부 지문·서술형만 남지 않는다', async () => {
        const faulty = (method: 'create' | 'update', count: number) => new Proxy(db, { get(target, key) {
            if (key === 'runTransaction') return (callback: any) => target.runTransaction(tx => { let calls = 0;
                return callback(new Proxy(tx, { get(transaction, property) {
                    if (property === method) return (...args: any[]) => { if (++calls === count) throw new Error('injected transaction failure'); return (transaction[method] as any)(...args); };
                    const value = (transaction as any)[property]; return typeof value === 'function' ? value.bind(transaction) : value;
                } })); });
            const value = (target as any)[key]; return typeof value === 'function' ? value.bind(target) : value;
        } });
        await assert.rejects(executeAuthoring(faulty('create', 2), 'admin', validateAuthoringCommand({ action: 'save', requestId: 'failed', package: authored(), baseSessionId: '' })));
        assert.equal((await db.collection('learning_sessions').get()).size, 0); assert.equal((await db.collection('assets').get()).size, 0);
        const s = await save('initial', withShort()); await assert.rejects(executeAuthoring(faulty('update', 2), 'admin', validateAuthoringCommand(approveCommand(s))));
        assert.equal((await db.doc(`learning_sessions/${s.session.sessionId}`).get()).data()!.status, 'DRAFT'); assert.equal((await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).exists, false);
    });
    it('브라우저 직접 쓰기는 본부라도 거부하며 기존 자료 권한은 유지한다', async () => {
        const s = await save(), admin = env.authenticatedContext('admin').firestore();
        for (const path of [`assets/${s.session.assetIds[0]}`, `learning_sessions/${s.session.sessionId}`]) {
            await assertSucceeds(getDoc(doc(admin, path))); await assertFails(updateDoc(doc(admin, path), { status: 'APPROVED' }));
            await assertFails(deleteDoc(doc(admin, path))); await assertFails(setDoc(doc(admin, path), { title: '관리 표식 제거' }));
        }
        await assertFails(setDoc(doc(admin, 'learning_sessions/forged'), { authoringVersion: s.package.schemaVersion, status: 'APPROVED' }));
        await assertFails(getDoc(doc(admin, 'assessment_authoring_requests/initial')));
        await assertSucceeds(setDoc(doc(admin, 'assets/legacy'), { title: '기존 자료' }));
        await assertFails(getDoc(doc(env.authenticatedContext('student').firestore(), `assets/${s.session.assetIds[0]}`)));
    });
    it('관리 원본의 서술형은 기존 별도 설정 경로에서 덮어쓰지 못한다', async () => {
        const s = await approve(await save('initial', withShort()));
        const source = (await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).data()!.source;
        const taskVersion = (await db.doc(`short_response_tasks/${s.session.sessionId}`).get()).data()!.version;
        assert.throws(() => validateShortResponse({ action: 'configure', sessionId: s.session.sessionId,
            expectedVersion: taskVersion,
            assetId: source.assetId, sourceHash: source.hash, ...s.package.shortResponse, passageIndex: undefined, reviewed: true }), e => e instanceof ShortResponseError);
        // 허용된 요청 형식에서도 별도 편집은 서버가 거부한다.
        const { passageIndex: _index, ...fields } = s.package.shortResponse!;
        await assert.rejects(executeShortResponse(db, 'admin', validateShortResponse({ action: 'configure', sessionId: s.session.sessionId,
            expectedVersion: taskVersion,
            assetId: source.assetId, sourceHash: source.hash, ...fields, reviewed: true })), e => e instanceof ShortResponseError && e.status === 409);
    });
    it('반려는 새 응시에서 제외하며 반복 요청에도 감사 기록을 바꾸지 않는다', async () => {
        const s = await approve(await save()); const command = { action: 'archive', sessionId: s.session.sessionId, expectedHash: s.contentHash };
        await run('admin', command); await run('admin', command);
        assert.equal((await db.doc(`learning_sessions/${s.session.sessionId}`).get()).data()!.archivedAt, now);
        assert.equal((await db.doc(`assets/${s.session.assetIds[0]}`).get()).data()!.status, 'REJECTED');
        await assert.rejects(approve(s), rejected(409));
    });
});

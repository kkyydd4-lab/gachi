import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { getApp, deleteApp } from 'firebase-admin/app';
import { doc, getDoc, setDoc, updateDoc, setLogLevel } from 'firebase/firestore';
import { adminFirestore } from '../../api/_lib/adminFirestore.js';
import { executeAssessment } from '../../api/_lib/assessmentEngine.js';
import { ShortResponseError, executeShortResponse, validateShortResponse } from '../../api/_lib/shortResponseEngine.js';
import { asset, form, allCorrect } from '../trustFixtures.js';
import { shortSource, shortSubmission } from '../shortResponseFixtures.js';
import type { TaskConfiguration, ShortResponseStatus, ShortResponseSubmission } from '../../types/shortResponse.js';
import { RESPONSE_RUBRIC } from '../../data/shortResponseRubric.js';
setLogLevel('silent');
const projectId = 'demo-gachi-security';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8095') throw new Error('로컬 검사 전용입니다.');
const db = adminFirestore(projectId);
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>;
const attemptId = 'short_attempt_00001';
const sourceAsset = { ...asset, assetId: shortSource.assetId, gradeGroup: '초등 중학년' as const, title: shortSource.title, content: shortSource.content };
const selectedForm = { ...form, sessionId: 'short-form', gradeGroup: '초등 중학년' as const, assetIds: [sourceAsset.assetId] };
const run = async (uid: string, input: object) => executeShortResponse(db, uid, validateShortResponse(input));
const rejected = (status: number) => (e: unknown) => e instanceof ShortResponseError && e.status === status;
const config = async () => {
    const current = await run('admin', { action: 'configuration', sessionId: selectedForm.sessionId }) as TaskConfiguration;
    return { action: 'configure', sessionId: selectedForm.sessionId, expectedVersion: current.task?.version || '', assetId: current.sources[0].assetId,
        sourceHash: current.sources[0].hash, prompt: '민재의 마음 변화를 글 속 근거 두 가지로 설명해주세요.', expectedUnderstanding: '숨김에서 인정과 책임으로 바뀌는 마음',
        evidenceExamples: ['꾸중이 두려워', '조각을 안전하게 치웠습니다'], fullExample: '처음에는 숨겼지만 나중에는 인정하고 조각을 안전하게 치웠습니다. 변화와 근거를 연결했습니다.',
        partialExample: '민재는 솔직해졌습니다. 변화의 방향만 나타납니다.', reviewed: true };
};
const prepare = async (uid = 'student-a', attempt = attemptId) => {
    await executeAssessment(db, uid, { action: 'start', requestId: attempt });
    await executeAssessment(db, uid, { action: 'save', attemptId: attempt, revision: 0, answers: allCorrect });
    await executeAssessment(db, uid, { action: 'submit', attemptId: attempt });
    await run('admin', await config());
    return run(uid, { action: 'status', attemptId: attempt }) as Promise<ShortResponseStatus>;
};
const submit = (version: string, uid = 'student-a', attempt = attemptId) => run(uid, { action: 'submit', attemptId: attempt, taskVersion: version, text: shortSubmission.text, help: 'NONE' }) as Promise<ShortResponseStatus>;
const review = () => ({ action: 'review', attemptId, expectedRevision: 0, comment: '지문의 행동을 근거로 변화의 방향을 설명했습니다.',
    criteria: RESPONSE_RUBRIC.map(r => ({ criterion: r.criterion, judgment: 'CONFIRMED', studentEvidence: '조각을 안전하게 치운 행동' })) });
before(async () => { env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8095, rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); await db.terminate(); await deleteApp(getApp(`assessment-${projectId}`)); });
beforeEach(async () => {
    await env.clearFirestore();
    const batch = db.batch();
    for (const [uid, academyId] of [['student-a', 'academy-a'], ['student-b', 'academy-b'], ['visitor', '']]) batch.set(db.doc(`users/${uid}`), { role: 'STUDENT', name: uid, academyId, grade: '초등 3학년', school: '예시' });
    batch.set(db.doc('users/admin'), { role: 'ADMIN', name: '본부' });
    batch.set(db.doc('users/pending'), { role: 'TEACHER', academyId: 'academy-a' });
    for (const suffix of ['a', 'b']) {
        batch.set(db.doc(`academies/academy-${suffix}`), { name: '예시 지점' });
        batch.set(db.doc(`users/teacher-${suffix}`), { role: 'TEACHER', name: `교사 ${suffix}`, academyId: `academy-${suffix}` });
        batch.set(db.doc(`teacher_approvals/teacher-${suffix}`), { active: true, academyId: `academy-${suffix}` });
    }
    batch.set(db.doc(`assets/${sourceAsset.assetId}`), sourceAsset);
    batch.set(db.doc(`learning_sessions/${selectedForm.sessionId}`), selectedForm);
    await batch.commit();
});
describe('선택적 서술형 원문과 교사 확인의 실제 서버 처리', () => {
    it('본부가 검토한 1개 과제만 연결하고 교사·학생의 설정을 거부한다', async () => {
        const input = await config();
        for (const uid of ['student-a', 'teacher-a', 'pending']) await assert.rejects(run(uid, input), rejected(403));
        const result = await run('admin', input) as TaskConfiguration;
        assert.equal(result.task!.approvedBy, 'admin');
        assert.equal(result.task!.source.content, sourceAsset.content);
        await assert.rejects(run('admin', { ...input, evidenceExamples: ['글에 없는 근거', '다른 근거'] }), rejected(409));
    });
    it('승인·학년·지문 변경·중복 근거·옛 설정의 덮어쓰기를 확인한다', async () => {
        const input = await config();
        await assert.rejects(run('admin', { ...input, evidenceExamples: ['없는 내용', '더 없는 내용'] }), rejected(400));
        await assert.rejects(run('admin', { ...input, evidenceExamples: ['꾸중이 두려워', '꾸중이 두려워'] }), rejected(400));
        await db.doc(`assets/${sourceAsset.assetId}`).update({ content: sourceAsset.content + ' 추가 문장' });
        await assert.rejects(run('admin', input), rejected(409));
        const changed = await config(); await run('admin', changed);
        await assert.rejects(run('admin', { ...changed, prompt: changed.prompt + ' 다시 생각해보세요.' }), rejected(409));
        await db.doc(`learning_sessions/${selectedForm.sessionId}`).update({ status: 'ARCHIVED' });
        await assert.rejects(run('admin', { action: 'configuration', sessionId: selectedForm.sessionId }), rejected(409));
    });
    it('객관식을 끝내기 전에는 서술형과 예시 답안을 전달하지 않는다', async () => {
        await run('admin', await config());
        const started = await executeAssessment(db, 'student-a', { action: 'start', requestId: attemptId });
        assert.equal(JSON.stringify(started).includes('fullExample'), false);
        await assert.rejects(run('student-a', { action: 'status', attemptId }), rejected(409));
    });
    it('추가 과제가 없어도 객관식 점수와 결과가 먼저 확정된다', async () => {
        await executeAssessment(db, 'student-a', { action: 'start', requestId: attemptId });
        const completed = await executeAssessment(db, 'student-a', { action: 'submit', attemptId });
        const status = await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus;
        assert.equal(completed.status, 'COMPLETED'); assert.equal(status.task, null);
        assert.equal((await db.doc(`assessment_results/${attemptId}`).get()).exists, true);
        assert.equal((await db.collection('assessment_short_responses').get()).size, 0);
    });
    it('새 추가 과제는 응시 당시 지문과 일치해야 하며 학생에게 채점 예시는 주지 않는다', async () => {
        const status = await prepare();
        assert.equal(JSON.stringify(status).includes('fullExample'), false);
        await db.doc(`assets/${sourceAsset.assetId}`).update({ content: '완전히 다른 지문. 다른 글의 근거.' });
        const input = await config();
        await run('admin', { ...input, evidenceExamples: ['완전히 다른 지문', '다른 글의 근거'] });
        const next = await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus;
        assert.equal(next.task, null);
        await assert.rejects(submit(status.task!.version), rejected(409));
    });
    it('동시·반복 제출은 원문 하나를 보존하고 객관식 결과를 바꾸지 않는다', async () => {
        const status = await prepare();
        const original = (await db.doc(`assessment_results/${attemptId}`).get()).data();
        const [a, b] = await Promise.all([submit(status.task!.version), submit(status.task!.version)]);
        assert.deepEqual(a, b); assert.equal((await db.collection('assessment_short_responses').get()).size, 1);
        assert.deepEqual((await db.doc(`assessment_results/${attemptId}`).get()).data(), original);
        await assert.rejects(run('student-a', { action: 'submit', attemptId, taskVersion: status.task!.version, text: '나중에 수정한 원문', help: 'NONE' }), rejected(409));
    });
    it('타인의 응답·미승인 교사·다른 지점 접근을 거부한다', async () => {
        const status = await prepare(); await submit(status.task!.version);
        for (const uid of ['student-b', 'teacher-b', 'pending']) {
            await assert.rejects(run(uid, { action: 'status', attemptId }), rejected(403));
            await assert.rejects(run(uid, review()), rejected(403));
        }
        await assert.rejects(run('student-a', review()), rejected(403));
    });
    it('네 기준의 확인에는 학생 원문의 실제 인용이 필요하다', async () => {
        const status = await prepare(); await submit(status.task!.version);
        await assert.rejects(run('teacher-a', { ...review(), criteria: review().criteria.map(c => ({ ...c, studentEvidence: '학생이 쓰지 않은 내용' })) }), rejected(400));
        const confirmed = await run('teacher-a', review()) as ShortResponseStatus;
        assert.equal(confirmed.submission!.review!.teacherUid, 'teacher-a');
        assert.equal(confirmed.submission!.review!.teacherName, '교사 a');
        assert.equal(confirmed.submission!.review!.criteria.length, 4);
        assert.equal(confirmed.submission!.text, shortSubmission.text);
        assert.equal((await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus).submission!.review!.comment, review().comment);
    });
    it('확인 재시도는 시각을 유지하고 다른 교사나 다른 내용으로 덮어쓰지 않는다', async () => {
        const status = await prepare(); await submit(status.task!.version);
        const first = await run('teacher-a', review());
        assert.deepEqual(await run('teacher-a', review()), first);
        await assert.rejects(run('admin', review()), rejected(409));
        await assert.rejects(run('teacher-a', { ...review(), comment: '다른 확인 의견' }), rejected(409));
    });
    it('도움 여부를 보존하고 빈 답변·변조 역할·확인자·중복 기준을 거부한다', async () => {
        const status = await prepare();
        for (const patch of [{ text: '' }, { help: 'toString' }, { teacherUid: 'admin' }, { review: {} }]) await assert.rejects(run('student-a', { action: 'submit', attemptId, taskVersion: status.task!.version, text: shortSubmission.text, help: 'NONE', ...patch }), rejected(400));
        const submitted = await run('student-a', { action: 'submit', attemptId, taskVersion: status.task!.version, text: shortSubmission.text, help: 'INPUT' }) as ShortResponseStatus;
        assert.equal(submitted.submission!.help, 'INPUT');
        await assert.rejects(run('teacher-a', { ...review(), criteria: review().criteria.map(c => ({ ...c, criterion: 'evidence' })) }), rejected(400));
        await assert.rejects(run('teacher-a', { ...review(), confirmedAt: 'fake' }), rejected(400));
    });
    it('미배정 방문자의 답변은 본부 대기 목록으로 전달하고 소속을 임의 배정하지 않는다', async () => {
        const status = await prepare('visitor'); await submit(status.task!.version, 'visitor');
        const hq = await run('admin', { action: 'queue' }) as ShortResponseSubmission[];
        assert.equal(hq[0].academyId, '');
        assert.equal((await run('teacher-a', { action: 'queue' }) as ShortResponseSubmission[]).length, 0);
        await assert.rejects(run('teacher-a', review()), rejected(403));
        await run('admin', review());
        assert.equal((await db.doc('users/visitor').get()).data()!.academyId, '');
    });
    it('승인 취소·학생 소속 이동·삭제된 계정의 접근을 차단한다', async () => {
        const status = await prepare(); await submit(status.task!.version);
        await db.doc('teacher_approvals/teacher-a').delete();
        await assert.rejects(run('teacher-a', { action: 'queue' }), rejected(403));
        await assert.rejects(run('teacher-a', review()), rejected(403));
        await db.doc('teacher_approvals/teacher-a').set({ active: true, academyId: 'academy-a' });
        await db.doc('users/student-a').update({ academyId: 'academy-b' });
        await assert.rejects(run('teacher-a', review()), rejected(403));
        assert.equal((await run('teacher-a', { action: 'queue' }) as ShortResponseSubmission[]).length, 0);
        await db.doc('users/student-a').delete();
        await assert.rejects(run('student-a', { action: 'status', attemptId }), rejected(403));
    });
    it('제출 뒤 과제가 바뀌어도 원래 질문·지문·교사 기준을 보존한다', async () => {
        const status = await prepare(); const submitted = await submit(status.task!.version);
        const input = await config(); await run('admin', { ...input, prompt: input.prompt + ' 민재의 행동도 확인해주세요.' });
        const restored = await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus;
        assert.equal(restored.task!.version, submitted.task!.version);
        assert.equal(restored.submission!.text, submitted.submission!.text);
        const queue = await run('teacher-a', { action: 'queue' }) as ShortResponseSubmission[];
        assert.equal(queue[0].task.prompt, status.task!.prompt);
        await run('teacher-a', review());
    });
    it('반려된 차시의 새 서술형 제출을 막고 이미 제출한 원문은 보존한다', async () => {
        const status = await prepare();
        await db.doc(`learning_sessions/${selectedForm.sessionId}`).update({ status: 'ARCHIVED' });
        assert.equal((await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus).task, null);
        await assert.rejects(submit(status.task!.version), rejected(409));
        await db.doc(`learning_sessions/${selectedForm.sessionId}`).update({ status: 'APPROVED' });
        const submitted = await submit(status.task!.version);
        await db.doc(`learning_sessions/${selectedForm.sessionId}`).update({ status: 'ARCHIVED' });
        assert.deepEqual((await run('student-a', { action: 'status', attemptId }) as ShortResponseStatus).submission, submitted.submission);
    });
    it('서로 다른 창의 다른 답변이 동시에 제출돼도 하나만 보존한다', async () => {
        const status = await prepare();
        const outcomes = await Promise.allSettled([submit(status.task!.version), run('student-a', { action: 'submit', attemptId, taskVersion: status.task!.version, text: '다른 창에서 작성한 답변', help: 'INPUT' })]);
        assert.equal(outcomes.filter(o => o.status === 'fulfilled').length, 1);
        assert.equal(outcomes.filter(o => o.status === 'rejected').length, 1);
        assert.equal((await db.collection('assessment_short_responses').get()).size, 1);
    });
    it('브라우저는 본부 계정도 과제·원문·확인 기록을 직접 읽거나 변경하지 못한다', async () => {
        const status = await prepare(); await submit(status.task!.version);
        for (const uid of ['student-a', 'teacher-a', 'admin']) {
            const client = env.authenticatedContext(uid).firestore();
            for (const collection of ['short_response_tasks', 'assessment_short_responses']) {
                const ref = doc(client, collection, collection === 'short_response_tasks' ? selectedForm.sessionId : attemptId);
                await assertFails(getDoc(ref)); await assertFails(setDoc(ref, { text: '가짜 기록' })); await assertFails(updateDoc(ref, { revision: 1 }));
            }
        }
    });
});

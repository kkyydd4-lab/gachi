import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteApp, getApp } from 'firebase-admin/app';
import { doc, getDoc, setDoc, updateDoc, setLogLevel } from 'firebase/firestore';
import { adminFirestore } from '../../api/_lib/adminFirestore.js';
import { AssessmentError, executeAssessment, validateRequest } from '../../api/_lib/assessmentEngine.js';
import { asset, form, allCorrect } from '../trustFixtures.js';
setLogLevel('silent');
const projectId = 'demo-gachi-security';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8095') throw new Error('로컬 검사 전용입니다.');
const db = adminFirestore(projectId);
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>;
const attemptId = 'server_attempt_student_0001';
let now = Date.parse('2026-10-09T00:00:00Z');
const run = (uid: string, input: Parameters<typeof executeAssessment>[2]) => executeAssessment(db, uid, input, () => now);
const start = (id = attemptId) => run('student-a', { action: 'start', requestId: id });
const status = (code: number) => (error: unknown) => error instanceof AssessmentError && error.status === code;
before(async () => { env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8095, rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); await db.terminate(); await deleteApp(getApp(`assessment-${projectId}`)); });
beforeEach(async () => {
    await env.clearFirestore(); now = Date.parse('2026-10-09T00:00:00Z');
    const batch = db.batch();
    for (const uid of ['student-a', 'student-b']) batch.set(db.doc(`users/${uid}`), { role: 'STUDENT', academyId: uid === 'student-a' ? 'academy-a' : 'academy-b', grade: '초등 2학년', school: '예시', name: uid });
    for (const suffix of ['a', 'b']) {
        batch.set(db.doc(`academies/academy-${suffix}`), { name: '예시 지점' });
        batch.set(db.doc(`users/teacher-${suffix}`), { role: 'TEACHER', academyId: `academy-${suffix}`, name: '예시 교사' });
        batch.set(db.doc(`teacher_approvals/teacher-${suffix}`), { active: true, academyId: `academy-${suffix}` });
    }
    batch.set(db.doc('users/admin'), { role: 'ADMIN' });
    batch.set(db.doc(`assets/${asset.assetId}`), asset);
    batch.set(db.doc(`learning_sessions/${form.sessionId}`), form);
    await batch.commit();
});
describe('실제 서버 SDK의 출제·답안·채점 트랜잭션', () => {
    it('문항과 마감은 서버에 고정하고 제출 전 정답·해설은 응답에 포함하지 않는다', async () => {
        const response = await start();
        assert.equal(response.deadlineAt - response.startedAt, 20 * 60_000);
        const serialized = JSON.stringify(response);
        for (const secret of ['"answer":', '"rationale":', '"errorCodes":', '"correctAnswer":']) assert.equal(serialized.includes(secret), false);
        assert.equal(response.formVersion.length, 64);
        await db.doc(`assets/${asset.assetId}`).update({ content: '나중에 바뀐 글', questions: asset.questions.map(q => ({ ...q, answer: 2 })) });
        const restored = await run('student-a', { action: 'resume', attemptId });
        assert.equal(restored.passages[0].content, asset.content);
        assert.equal(restored.formVersion, response.formVersion);
        await run('student-a', { action: 'save', attemptId, revision: 0, answers: allCorrect });
        const submitted = await run('student-a', { action: 'submit', attemptId });
        assert.equal(submitted.result!.totalScore, 100);
        assert.equal(submitted.result!.formVersion, response.formVersion);
        const evidence = submitted.result!.responseEvidence!;
        assert.equal(evidence.sources[0].content, asset.content);
        assert.equal(evidence.responses.length, 12);
        assert.equal(evidence.responses[0].selectedAnswer, 1);
        assert.equal(evidence.responses[0].correctAnswer, 1);
        assert.equal(evidence.responses[0].outcome, 'CORRECT');
        assert.deepEqual((await db.doc(`assessment_results/${attemptId}`).get()).data()!.result.responseEvidence, evidence);
    });
    it('동시에 시작해도 하나의 진행 중 응시만 만들고 시간 연장을 허용하지 않는다', async () => {
        const [a, b] = await Promise.all([start(), start('server_attempt_student_0002')]);
        assert.equal(a.attemptId, b.attemptId);
        assert.equal((await db.collection('assessment_attempts').get()).size, 1);
        now += 5000;
        const c = await start('server_attempt_student_0003');
        assert.equal(c.deadlineAt, a.deadlineAt);
    });
    it('답안 저장 재시도는 한 번 반영하며 이전 창의 다른 답은 거부한다', async () => {
        await start();
        const saved = await run('student-a', { action: 'save', attemptId, revision: 0, answers: { 1: 1 } });
        const retried = await run('student-a', { action: 'save', attemptId, revision: 0, answers: { 1: 1 } });
        assert.equal(saved.revision, retried.revision);
        await assert.rejects(run('student-a', { action: 'save', attemptId, revision: 0, answers: { 1: 2 } }), status(409));
        assert.equal((await run('student-a', { action: 'resume', attemptId })).answers[1], 1);
    });
    it('제한 시간 뒤의 답안은 거부하고 이미 저장된 응답만 채점한다', async () => {
        const a = await start();
        await run('student-a', { action: 'save', attemptId, revision: 0, answers: { 1: 1 } });
        now = a.deadlineAt;
        await assert.rejects(run('student-a', { action: 'save', attemptId, revision: 1, answers: allCorrect }), status(410));
        const submitted = await run('student-a', { action: 'submit', attemptId });
        assert.equal(submitted.result!.responseSummary!.correct, 1);
        assert.equal(submitted.result!.responseSummary!.unanswered, 11);
        assert.equal(submitted.result!.responseEvidence!.responses.filter(r => r.outcome === 'UNANSWERED').length, 11);
        assert.equal(submitted.result!.responseEvidence!.responses[1].selectedAnswer, null);
    });
    it('다른 학생의 응시와 교사 계정의 학생 응시는 거부한다', async () => {
        await start();
        for (const action of ['resume', 'submit'] as const) await assert.rejects(run('student-b', { action, attemptId }), status(403));
        await assert.rejects(run('student-b', { action: 'save', attemptId, revision: 0, answers: allCorrect }), status(403));
        await assert.rejects(run('teacher-a', { action: 'start', requestId: 'server_teacher_attempt_01' }), status(403));
    });
    it('존재하지 않는 문항·선택지·소속 변경을 거부한다', async () => {
        await start();
        for (const answers of [{ 999: 1 }, { 1: 100 }, { 1: 1.5 }]) await assert.rejects(run('student-a', { action: 'save', attemptId, revision: 0, answers }), status(400));
        await db.doc('users/student-a').update({ academyId: 'academy-b' });
        await assert.rejects(run('student-a', { action: 'submit', attemptId }), status(409));
    });
    it('동시·반복 제출은 결과·확정 로그를 한 번만 만들고 교사 메모를 지우지 않는다', async () => {
        await start();
        await run('student-a', { action: 'save', attemptId, revision: 0, answers: allCorrect });
        const [a, b] = await Promise.all([run('student-a', { action: 'submit', attemptId }), run('student-a', { action: 'submit', attemptId })]);
        assert.deepEqual(a.result, b.result);
        assert.equal((await db.collection('assessment_results').get()).size, 1);
        assert.equal((await db.collection('test_sessions').get()).size, 1);
        await db.doc('users/student-a').update({ 'testResult.teacherNote': '교사 의견' });
        await run('student-a', { action: 'submit', attemptId });
        assert.equal((await db.doc('users/student-a').get()).data()!.testResult.teacherNote, '교사 의견');
    });
    it('보존 중인 이전 결과는 재채점하지 않고 새 응시로 별도 확정한다', async () => {
        const old = { totalScore: 5, generatedAt: '2099-01-01', attemptId: 'legacy-record' };
        await db.doc('users/student-a').update({ testResult: old, testHistory: [old] });
        await start();
        const latest = await run('student-a', { action: 'submit', attemptId });
        const profile = (await db.doc('users/student-a').get()).data()!;
        assert.equal(profile.testResult.attemptId, latest.attemptId);
        assert.deepEqual(profile.testHistory, [old]);
    });
    it('제출 트랜잭션이 실패하면 점수·결과 일부만 남기지 않는다', async () => {
        await start();
        await db.doc(`test_sessions/${attemptId}`).set({ userId: 'student-a', summary: { totalScore: 3 } });
        await assert.rejects(run('student-a', { action: 'submit', attemptId }));
        assert.equal((await db.doc(`assessment_attempts/${attemptId}`).get()).data()!.status, 'ACTIVE');
        assert.equal((await db.collection('assessment_results').get()).size, 0);
        assert.equal((await db.doc('users/student-a').get()).data()!.testResult, undefined);
    });
    it('시험 중 프로필 학년이 바뀌어도 응시 당시 학년·학교를 기록한다', async () => {
        await start();
        await db.doc('users/student-a').update({ grade: '중등 3학년', school: '변경된 학교' });
        const result = await run('student-a', { action: 'submit', attemptId });
        assert.equal(result.result!.gradeAtStart, '초등 2학년');
        assert.equal(result.result!.gradeGroup, '초등 저학년');
        assert.deepEqual((await db.doc(`test_sessions/${attemptId}`).get()).data()!.userInfo, { grade: '초등 2학년', school: '예시' });
    });
    it('미승인 차시·누락 지문은 축소 출제하지 않고 시작을 중단한다', async () => {
        await db.doc(`learning_sessions/${form.sessionId}`).update({ status: 'DRAFT' });
        await assert.rejects(start(), status(409));
        await db.doc(`learning_sessions/${form.sessionId}`).update({ status: 'APPROVED', assetIds: [asset.assetId, 'missing-asset'] });
        await assert.rejects(start(), status(409));
        assert.equal((await db.collection('assessment_attempts').get()).size, 0);
    });
    it('클라이언트는 정답·응시 원본·확정 결과에 직접 접근하거나 쓰지 못한다', async () => {
        await start(); await run('student-a', { action: 'submit', attemptId });
        const student = env.authenticatedContext('student-a').firestore();
        const teacher = env.authenticatedContext('teacher-a').firestore();
        const other = env.authenticatedContext('teacher-b').firestore();
        const admin = env.authenticatedContext('admin').firestore();
        await assertFails(getDoc(doc(student, 'assets', asset.assetId)));
        await assertFails(getDoc(doc(student, 'assessment_attempts', attemptId)));
        await assertFails(getDoc(doc(admin, 'assessment_attempts', attemptId)));
        await assertSucceeds(getDoc(doc(student, 'assessment_results', attemptId)));
        await assertSucceeds(getDoc(doc(teacher, 'assessment_results', attemptId)));
        await assertFails(getDoc(doc(other, 'assessment_results', attemptId)));
        for (const client of [student, teacher, admin]) {
            await assertFails(updateDoc(doc(client, 'assessment_results', attemptId), { 'result.totalScore': 100 }));
            await assertFails(setDoc(doc(client, 'assessment_attempts', 'fake_attempt_00001'), { userId: 'student-a' }));
        }
    });
    it('점수·마감·시험지를 API 요청에 끼워 넣어도 받지 않는다', () => {
        for (const patch of [{ totalScore: 100 }, { answers: allCorrect }, { deadlineAt: now + 1_000_000 }, { passages: [asset] }]) {
            assert.throws(() => validateRequest({ action: 'submit', attemptId, ...patch }), status(400));
        }
    });
    it('삭제된 프로필의 인증 세션으로 보호된 결과를 열람하지 못한다', async () => {
        await start(); await run('student-a', { action: 'submit', attemptId });
        await db.doc('users/student-a').delete();
        await assertFails(getDoc(doc(env.authenticatedContext('student-a').firestore(), 'assessment_results', attemptId)));
    });
    it('같은 시각에 끝낸 새 응시도 순서를 보존하고 이전 제출 재시도가 최신 결과를 덮지 않는다', async () => {
        await start();
        const first = await run('student-a', { action: 'submit', attemptId });
        const next = await start('server_attempt_student_0002');
        await run('student-a', { action: 'save', attemptId: next.attemptId, revision: 0, answers: allCorrect });
        const second = await run('student-a', { action: 'submit', attemptId: next.attemptId });
        assert.ok(second.result!.generatedAt > first.result!.generatedAt);
        await run('student-a', { action: 'submit', attemptId });
        assert.equal((await db.doc('users/student-a').get()).data()!.testResult.attemptId, next.attemptId);
    });
    it('소속 이동으로 새 응시가 생긴 뒤 예전 활성 응시는 제출할 수 없다', async () => {
        await start();
        await db.doc('users/student-a').update({ academyId: 'academy-b' });
        const next = await start('server_attempt_student_0002');
        assert.notEqual(next.attemptId, attemptId);
        await db.doc('users/student-a').update({ academyId: 'academy-a' });
        await assert.rejects(run('student-a', { action: 'submit', attemptId }), status(409));
    });
});

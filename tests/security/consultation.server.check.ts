import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { getApp, deleteApp } from 'firebase-admin/app';
import { doc, getDoc, query, collection, where, getDocs, setLogLevel } from 'firebase/firestore';
import { adminFirestore } from '../../api/_lib/adminFirestore.js';
import { ConsultationError, executeConsultation, validateConsultation } from '../../api/_lib/consultationEngine.js';
import type { ConsultationRequest } from '../../types/domain.js';
setLogLevel('silent');
const projectId = 'demo-gachi-security';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8095') throw new Error('로컬 검사 전용입니다.');
const db = adminFirestore(projectId);
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>;
const input = (id = 'request_1') => ({ action: 'create', requestId: id, contactPhone: '010-1234-5678', message: '읽기 상담', preferredAcademyId: 'academy-a', sharingConsent: true });
const run = (uid: string, command: object) => executeConsultation(db, uid, validateConsultation(command));
const create = (id = 'request_1') => run('visitor', input(id)) as Promise<ConsultationRequest>;
const assign = (teacherUid = 'teacher-a', academyId = 'academy-a', expectedAcademyId = '', expectedTeacherUid = '') => run('admin', { action: 'assign', requestId: 'request_1', teacherUid, academyId, expectedAcademyId, expectedTeacherUid });
const denied = (code: number) => (err: unknown) => err instanceof ConsultationError && err.status === code;
before(async () => { env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8095, rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); await db.terminate(); await deleteApp(getApp(`assessment-${projectId}`)); });
beforeEach(async () => {
    await env.clearFirestore();
    const batch = db.batch();
    batch.set(db.doc('users/visitor'), { role: 'STUDENT', academyId: '', name: '첫 방문 학생', grade: '초등 3학년', parentPhone: '010-1111-2222', testResult: { totalScore: 70 } });
    batch.set(db.doc('users/other'), { role: 'STUDENT', academyId: 'academy-b' });
    batch.set(db.doc('users/admin'), { role: 'ADMIN' });
    batch.set(db.doc('users/pending'), { role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'APPROVED' });
    batch.set(db.doc('users/teacher-peer'), { role: 'TEACHER', academyId: 'academy-a' });
    batch.set(db.doc('teacher_approvals/teacher-peer'), { active: true, academyId: 'academy-a' });
    for (const suffix of ['a', 'b']) {
        batch.set(db.doc(`academies/academy-${suffix}`), { name: `${suffix}지점`, region: '예시 지역', code: 'SECRET_JOIN_CODE' });
        batch.set(db.doc(`users/teacher-${suffix}`), { role: 'TEACHER', academyId: `academy-${suffix}`, name: `${suffix}교사` });
        batch.set(db.doc(`teacher_approvals/teacher-${suffix}`), { active: true, academyId: `academy-${suffix}` });
    }
    await batch.commit();
});
describe('첫 방문 학부모 상담의 실제 서버 처리와 접근 제한', () => {
    it('미배정 방문자의 이름·학년은 실제 계정에서 가져오고 희망 지점과 배정을 구분한다', async () => {
        const result = await run('visitor', { ...input(), studentUid: 'other', studentName: '위조 이름', grade: '가짜', academyId: 'academy-b', status: 'DONE' }) as ConsultationRequest;
        assert.equal(result.studentUid, 'visitor'); assert.equal(result.studentName, '첫 방문 학생');
        assert.equal(result.grade, '초등 3학년'); assert.equal(result.academyId, ''); assert.equal(result.preferredAcademyId, 'academy-a');
        assert.equal(result.status, 'PENDING'); assert.ok(result.sharingConsentAt);
    });
    it('동시 신청과 재시도는 하나의 대기 요청만 생성하며 문의 원문을 덮어쓰지 않는다', async () => {
        const [a, b] = await Promise.all([create(), create('request_2')]);
        assert.equal(a.id, b.id); assert.equal((await db.collection('consultation_requests').get()).size, 1);
        const retry = await run('visitor', { ...input('retry_3'), message: '나중에 바꾼 내용' }) as ConsultationRequest;
        assert.equal(retry.message, '읽기 상담'); assert.equal(retry.id, a.id);
    });
    it('동의·연락처·희망 지점이 유효하지 않으면 접수하지 않는다', async () => {
        for (const patch of [{ sharingConsent: false }, { contactPhone: 'invalid' }, { message: 'x'.repeat(1001) }]) {
            assert.throws(() => validateConsultation({ ...input(), ...patch }), denied(400));
        }
        await assert.rejects(run('visitor', { ...input(), preferredAcademyId: 'missing' }), denied(400));
        assert.equal((await db.collection('consultation_requests').get()).size, 0);
    });
    it('지점 안내에는 가입 코드나 학생 정보를 포함하지 않는다', async () => {
        const directory = await run('visitor', { action: 'directory' }) as object[];
        assert.equal(directory.length, 2); assert.equal(JSON.stringify(directory).includes('SECRET_JOIN_CODE'), false);
        assert.deepEqual(Object.keys(directory[0]).sort(), ['id', 'name', 'region']);
        await assert.rejects(run('pending', { action: 'directory' }), denied(403));
    });
    it('본부만 실제 승인된 같은 지점 교사를 배정할 수 있다', async () => {
        await create();
        await assert.rejects(run('teacher-a', { action: 'assign', requestId: 'request_1', academyId: 'academy-a', teacherUid: 'teacher-a', expectedAcademyId: '' }), denied(403));
        await assert.rejects(assign('pending'), denied(400));
        await assert.rejects(assign('teacher-b'), denied(400));
        await assign();
        const assigned = (await db.doc('consultation_requests/request_1').get()).data()!;
        assert.equal(assigned.assignedTeacherUid, 'teacher-a'); assert.equal(assigned.assignedBy, 'admin');
        assert.equal((await db.doc('users/visitor').get()).data()!.academyId, '');
        assert.equal((await db.doc('users/visitor').get()).data()!.testResult.totalScore, 70);
    });
    it('배정 전에는 교사가 읽지 못하고 배정 후에도 다른 지점과 다른 학생은 접근하지 못한다', async () => {
        await create();
        const client = (uid: string) => env.authenticatedContext(uid).firestore();
        await assertFails(getDoc(doc(client('teacher-a'), 'consultation_requests', 'request_1')));
        await assign();
        await assertSucceeds(getDoc(doc(client('visitor'), 'consultation_requests', 'request_1')));
        await assertSucceeds(getDoc(doc(client('teacher-a'), 'consultation_requests', 'request_1')));
        await assertSucceeds(getDocs(query(collection(client('teacher-a'), 'consultation_requests'), where('academyId', '==', 'academy-a'), where('status', '==', 'PENDING'))));
        await assertFails(getDoc(doc(client('teacher-b'), 'consultation_requests', 'request_1')));
        await assertFails(getDoc(doc(client('other'), 'consultation_requests', 'request_1')));
        // 상담 정보 전달이 전체 학습 기록 접근 권한으로 확대되지 않는다.
        await assertFails(getDoc(doc(client('teacher-a'), 'users', 'visitor')));
        await db.doc('users/visitor').delete();
        await assertFails(getDoc(doc(client('visitor'), 'consultation_requests', 'request_1')));
    });
    it('다른 교사·학생은 완료할 수 없고 담당 교사는 중복 완료해도 같은 기록을 받는다', async () => {
        await create(); await assign();
        for (const uid of ['visitor', 'teacher-b', 'teacher-peer', 'pending']) await assert.rejects(run(uid, { action: 'complete', requestId: 'request_1' }), denied(403));
        const first = await run('teacher-a', { action: 'complete', requestId: 'request_1' }) as ConsultationRequest;
        const second = await run('teacher-a', { action: 'complete', requestId: 'request_1' }) as ConsultationRequest;
        assert.equal(first.status, 'DONE'); assert.equal(first.completedAt, second.completedAt);
        assert.equal(first.completedBy, 'teacher-a');
    });
    it('완료 뒤 새 신청을 받아도 기존 접수와 완료 기록을 보존한다', async () => {
        await create(); await assign(); await run('teacher-a', { action: 'complete', requestId: 'request_1' });
        const next = await create('request_2'); assert.equal(next.status, 'PENDING');
        assert.equal((await db.collection('consultation_requests').get()).size, 2);
        assert.equal((await run('visitor', { action: 'status' }) as ConsultationRequest).id, 'request_2');
    });
    it('승인이 취소되면 완료 처리와 접수 조회가 즉시 차단된다', async () => {
        await create(); await assign(); await db.doc('teacher_approvals/teacher-a').delete();
        await assert.rejects(run('teacher-a', { action: 'complete', requestId: 'request_1' }), denied(403));
        await assertFails(getDoc(doc(env.authenticatedContext('teacher-a').firestore(), 'consultation_requests', 'request_1')));
    });
    it('변경된 상담 배정을 오래된 목록으로 덮어쓰지 않는다', async () => {
        await create(); await assign();
        await assert.rejects(assign('teacher-b', 'academy-b', ''), denied(409));
        await assert.rejects(assign('teacher-a', 'academy-a', 'academy-a', ''), denied(409));
        await assign('teacher-b', 'academy-b', 'academy-a', 'teacher-a');
        await assert.rejects(run('teacher-a', { action: 'complete', requestId: 'request_1' }), denied(403));
    });
    it('이전 미배정 접수는 본부가 동의를 대신 만들지 않고 보호자가 직접 확인한다', async () => {
        await db.doc('consultation_requests/old_request').set({ id: 'old_request', studentUid: 'visitor', studentName: '첫 방문 학생', academyId: '', status: 'PENDING', requestedAt: '2026-10-08' });
        await assert.rejects(run('admin', { action: 'assign', requestId: 'old_request', academyId: 'academy-a', teacherUid: 'teacher-a', expectedAcademyId: '' }), denied(409));
        const upgraded = await create(); assert.equal(upgraded.id, 'old_request'); assert.equal(upgraded.requestedAt, '2026-10-08');
        assert.ok(upgraded.sharingConsentAt); assert.equal(upgraded.contactPhone, '010-1234-5678');
        await run('admin', { action: 'assign', requestId: 'old_request', academyId: 'academy-a', teacherUid: 'teacher-a', expectedAcademyId: '' });
        assert.equal((await db.collection('consultation_requests').get()).size, 1);
    });
});

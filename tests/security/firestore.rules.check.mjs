import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, setDoc, updateDoc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, deleteDoc, setLogLevel } from 'firebase/firestore';
setLogLevel('silent'); // 권한 거부는 예상된 검사 결과이며 실패한 단언은 테스트 실행기가 출력한다.

const projectId = 'demo-gachi-security';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8095') throw new Error('안전한 로컬 에뮬레이터 주소가 아닙니다.');
let env;
const db = uid => env.authenticatedContext(uid).firestore();
const guest = () => env.unauthenticatedContext().firestore();
const user = (role, academyId = '') => ({ role, academyId, name: '예시 계정', school: '예시 학교', grade: '초등 3학년', phone: '', signupDate: '2026-10-09' });
const writing = (id = 'writing-a', studentUid = 'student-a', academyId = 'academy-a') => ({ id, studentUid, studentName: '학생', academyId, gradeGroup: '초등 중학년', title: '제출 글', content: '학생이 직접 쓴 글입니다.', genre: '기타', submittedAt: '2026-10-09', status: 'SUBMITTED' });
const approval = academyId => ({ academyId, active: true, approvedBy: 'admin', approvedAt: serverTimestamp() });

before(async () => {
    env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8095, rules: readFileSync('firestore.rules', 'utf8') } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
        const batch = writeBatch(context.firestore());
        for (const id of ['academy-a', 'academy-b']) batch.set(doc(context.firestore(), 'academies', id), { id, name: id, code: id, region: '예시' });
        const profiles = { admin: user('ADMIN'), 'teacher-a': user('TEACHER', 'academy-a'), 'teacher-b': user('TEACHER', 'academy-b'),
            director: { ...user('TEACHER', 'academy-a'), isAcademyAdmin: true }, pending: { ...user('TEACHER'), teacherApproval: 'PENDING', requestedAcademyId: 'academy-a' },
            legacy: { ...user('TEACHER', 'academy-a'), teacherApproval: 'APPROVED', isAcademyAdmin: true }, emptyteacher: { ...user('TEACHER'), isAcademyAdmin: true },
            'student-a': { ...user('STUDENT', 'academy-a'), testResult: { generatedAt: 'old-result', totalScore: 75, teacherNote: '교사가 남긴 메모' } },
            'student-b': user('STUDENT', 'academy-b'), unassigned: user('STUDENT') };
        for (const [uid, data] of Object.entries(profiles)) batch.set(doc(context.firestore(), 'users', uid), data);
        for (const uid of ['teacher-a', 'teacher-b', 'director']) batch.set(doc(context.firestore(), 'teacher_approvals', uid), approval(profiles[uid].academyId));
        batch.set(doc(context.firestore(), 'academy_join_codes', 'JOIN_A'), { academyId: 'academy-a', name: '예시 지점', region: '예시', active: true });
        for (const suffix of ['a', 'b']) {
            batch.set(doc(context.firestore(), 'writings', `writing-${suffix}`), writing(`writing-${suffix}`, `student-${suffix}`, `academy-${suffix}`));
            batch.set(doc(context.firestore(), 'reading_logs', `reading-${suffix}`), { studentUid: `student-${suffix}`, academyId: `academy-${suffix}` });
            batch.set(doc(context.firestore(), 'consultation_requests', `consult-${suffix}`), { studentUid: `student-${suffix}`, academyId: `academy-${suffix}`, status: 'PENDING' });
            batch.set(doc(context.firestore(), 'test_sessions', `attempt-${suffix}`), { userId: `student-${suffix}` });
        }
        batch.set(doc(context.firestore(), 'manuals', 'one'), { content: '운영 매뉴얼' });
        await batch.commit();
    });
});

describe('가입과 권한 상승 방지', () => {
    it('연락처 없는 진단 가입을 허용하되 동의 범위를 직접 해제하지 못한다', async () => {
        const client = db('diagnostic-parent');
        const profile = { ...user('STUDENT'), school: '', phone: '', parentPhone: '', consentScope: 'DIAGNOSTIC_V1',
            consentVersion: 'parent-diagnostic-v1', consentAgreedAt: '2026-10-09', guardianDeclaredAt: '2026-10-09' };
        await assertSucceeds(setDoc(doc(client, 'users', 'diagnostic-parent'), profile));
        await assertFails(updateDoc(doc(client, 'users', 'diagnostic-parent'), { consentScope: '' }));
        await assertFails(setDoc(doc(client, 'writings', 'diagnostic-writing'), writing('diagnostic-writing', 'diagnostic-parent', '')));
        await assertFails(setDoc(doc(client, 'reading_logs', 'diagnostic-reading'), { id: 'diagnostic-reading', studentUid: 'diagnostic-parent', academyId: '' }));
    });
    it('불완전하거나 다른 범위의 동의 메타데이터를 새 프로필에 넣지 못한다', async () => {
        for (const extra of [{ consentScope: 'AI_ALL' }, { consentScope: 'DIAGNOSTIC_V1' }, { guardianDeclaredAt: '2026-10-09' }])
            await assertFails(setDoc(doc(db('attacker'), 'users', 'attacker'), { ...user('STUDENT'), ...extra }));
    });
    it('미배정 학생과 코드가 맞는 학생은 본인 프로필을 만들 수 있다', async () => {
        await assertSucceeds(setDoc(doc(db('new-student'), 'users', 'new-student'), user('STUDENT')));
        await assertSucceeds(setDoc(doc(db('joined-student'), 'users', 'joined-student'), { ...user('STUDENT', 'academy-a'), academyJoinCode: 'JOIN_A' }));
    });
    it('교사 가입은 실제 소속 없이 승인 대기와 희망 지점만 저장한다', async () => {
        await assertSucceeds(setDoc(doc(db('new-teacher'), 'users', 'new-teacher'), { ...user('TEACHER'), teacherApproval: 'PENDING', requestedAcademyId: 'academy-a', academyJoinCode: 'JOIN_A' }));
        await assertFails(getDoc(doc(db('new-teacher'), 'users', 'student-a')));
    });
    for (const [name, extra] of Object.entries({ 관리자: { role: 'ADMIN' }, 원장: { isAcademyAdmin: true }, 승인: { teacherApproval: 'APPROVED' }, 담당교사: { assignedTeacherId: 'teacher-a' }, 점수: { testResult: { totalScore: 100 } } })) {
        it(`가입 때 ${name} 권한·값을 임의로 부여할 수 없다`, async () => {
            await assertFails(setDoc(doc(db('attacker'), 'users', 'attacker'), { ...user('STUDENT'), ...extra }));
        });
    }
    it('다른 지점 코드나 비활성 코드를 소속 증명으로 사용할 수 없다', async () => {
        await assertFails(setDoc(doc(db('attacker'), 'users', 'attacker'), { ...user('STUDENT', 'academy-b'), academyJoinCode: 'JOIN_A' }));
        await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'academy_join_codes', 'JOIN_A'), { active: false }));
        await assertFails(setDoc(doc(db('attacker'), 'users', 'attacker'), { ...user('STUDENT', 'academy-a'), academyJoinCode: 'JOIN_A' }));
    });
    it('가입자·기존 교사가 승인 기록을 스스로 발급할 수 없다', async () => {
        for (const uid of ['student-a', 'pending', 'legacy', 'teacher-a']) await assertFails(setDoc(doc(db(uid), 'teacher_approvals', uid), { ...approval('academy-a'), approvedBy: uid }));
    });
    for (const [field, value] of Object.entries({ role: 'ADMIN', academyId: 'academy-b', isAcademyAdmin: true, teacherApproval: 'APPROVED', assignedTeacherId: 'teacher-b' })) {
        it(`학생은 ${field}를 변경할 수 없다`, async () => { await assertFails(updateDoc(doc(db('student-a'), 'users', 'student-a'), { [field]: value })); });
    }
    it('교사도 자기 지점·원장 플래그를 변경할 수 없다', async () => {
        await assertFails(updateDoc(doc(db('teacher-a'), 'users', 'teacher-a'), { academyId: 'academy-b' }));
        await assertFails(updateDoc(doc(db('teacher-a'), 'users', 'teacher-a'), { isAcademyAdmin: true }));
    });
    it('본부는 프로필과 승인 기록을 함께 저장하여 승인·취소할 수 있다', async () => {
        const client = db('admin');
        const batch = writeBatch(client);
        batch.update(doc(client, 'users', 'pending'), { academyId: 'academy-a', teacherApproval: 'APPROVED' });
        batch.set(doc(client, 'teacher_approvals', 'pending'), approval('academy-a'));
        await assertSucceeds(batch.commit());
        await assertSucceeds(getDoc(doc(db('pending'), 'users', 'student-a')));
        await assertSucceeds(deleteDoc(doc(db('admin'), 'teacher_approvals', 'pending')));
        await assertFails(getDoc(doc(db('pending'), 'users', 'student-a')));
    });
});

describe('지점별 학생·기록 열람', () => {
    for (const uid of ['pending', 'legacy', 'emptyteacher']) it(`${uid} 교사는 승인 없이 학생을 읽을 수 없다`, async () => {
        await assertFails(getDoc(doc(db(uid), 'users', 'student-a')));
        await assertFails(getDoc(doc(db(uid), 'manuals', 'one')));
    });
    it('승인된 교사는 자기 지점 학생만 조회한다', async () => {
        await assertSucceeds(getDoc(doc(db('teacher-a'), 'users', 'student-a')));
        await assertFails(getDoc(doc(db('teacher-a'), 'users', 'student-b')));
        await assertSucceeds(getDocs(query(collection(db('teacher-a'), 'users'), where('academyId', '==', 'academy-a'), where('role', '==', 'STUDENT'))));
        await assertFails(getDocs(collection(db('teacher-a'), 'users')));
    });
    for (const collectionName of ['writings', 'reading_logs', 'consultation_requests']) it(`${collectionName}는 다른 지점에서 읽지 못한다`, async () => {
        const prefix = { writings: 'writing', reading_logs: 'reading', consultation_requests: 'consult' }[collectionName];
        await assertSucceeds(getDoc(doc(db('teacher-a'), collectionName, `${prefix}-a`)));
        await assertFails(getDoc(doc(db('teacher-a'), collectionName, `${prefix}-b`)));
        await assertSucceeds(getDocs(query(collection(db('teacher-a'), collectionName), where('academyId', '==', 'academy-a'))));
        await assertFails(getDocs(collection(db('teacher-a'), collectionName)));
    });
    it('학생·익명 사용자는 다른 학생을 읽지 못한다', async () => {
        await assertSucceeds(getDoc(doc(db('student-a'), 'users', 'student-a')));
        await assertFails(getDoc(doc(db('student-a'), 'users', 'student-b')));
        await assertFails(getDoc(doc(guest(), 'users', 'student-a')));
    });
    it('승인 지점과 프로필 지점이 불일치하면 차단한다', async () => {
        await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'users', 'teacher-a'), { academyId: 'academy-b' }));
        await assertFails(getDoc(doc(db('teacher-a'), 'users', 'student-a')));
        await assertFails(getDoc(doc(db('teacher-a'), 'users', 'student-b')));
    });
    it('원장은 같은 지점 교사를 읽지만 일반 교사는 다른 교사를 읽지 못한다', async () => {
        await assertSucceeds(getDocs(query(collection(db('director'), 'users'), where('academyId', '==', 'academy-a'), where('role', '==', 'TEACHER'))));
        await assertFails(getDoc(doc(db('teacher-a'), 'users', 'director')));
        await assertFails(getDoc(doc(db('director'), 'users', 'teacher-b')));
    });
});

describe('가입 코드와 지점 관리', () => {
    it('익명 가입자는 입력한 코드 하나만 확인하고 전체 코드는 열거하지 못한다', async () => {
        await assertSucceeds(getDoc(doc(guest(), 'academy_join_codes', 'JOIN_A')));
        await assertFails(getDocs(collection(guest(), 'academy_join_codes')));
        await assertFails(getDocs(collection(guest(), 'academies')));
        await assertFails(getDoc(doc(guest(), 'academies', 'academy-a')));
    });
    it('교사는 자기 지점 코드만 읽고 본부만 코드를 추가·변경한다', async () => {
        await assertSucceeds(getDoc(doc(db('teacher-a'), 'academies', 'academy-a')));
        await assertFails(getDoc(doc(db('teacher-a'), 'academies', 'academy-b')));
        await assertFails(setDoc(doc(db('teacher-a'), 'academy_join_codes', 'NEW_CODE'), { academyId: 'academy-a', name: 'a', region: '', active: true }));
        await assertSucceeds(setDoc(doc(db('admin'), 'academy_join_codes', 'NEW_CODE'), { academyId: 'academy-a', name: 'a', region: '', active: true }));
    });
});

async function confirmWriting(uid, id = 'writing-a', overrides = {}) {
    const client = db(uid);
    const batch = writeBatch(client);
    const confirmation = { writingId: id, studentUid: 'student-a', academyId: 'academy-a', teacherUid: uid, teacherName: '예시 계정', comment: '직접 확인한 코멘트', confirmedAt: serverTimestamp(), ...overrides };
    batch.set(doc(client, 'writing_confirmations', id), confirmation);
    batch.update(doc(client, 'writings', id), { status: 'TEACHER_CONFIRMED', teacherComment: confirmation.comment, confirmedBy: confirmation.teacherName, confirmedByUid: uid, confirmedAt: '2026-10-09' });
    return batch.commit();
}
describe('글쓰기 교사 확인과 변경 범위', () => {
    it('학생은 자기 지점에 원문을 제출하고 AI 초안을 저장할 수 있다', async () => {
        await assertSucceeds(setDoc(doc(db('student-a'), 'writings', 'new-writing'), writing('new-writing')));
        await assertSucceeds(updateDoc(doc(db('student-a'), 'writings', 'writing-a'), { status: 'AI_REVIEWED', aiReview: { overall: 'AI 초안' } }));
    });
    it('학생은 확인 완료 상태·코멘트·보호된 확인 기록을 만들 수 없다', async () => {
        await assertFails(setDoc(doc(db('student-a'), 'writings', 'fake'), { ...writing('fake'), status: 'TEACHER_CONFIRMED', teacherComment: '가짜 확인' }));
        await assertFails(updateDoc(doc(db('student-a'), 'writings', 'writing-a'), { status: 'TEACHER_CONFIRMED', teacherComment: '가짜 확인', confirmedByUid: 'teacher-a' }));
        await assertFails(confirmWriting('student-a'));
    });
    it('승인 교사는 자기 지점 학생의 원문을 바꾸지 않고 확인한다', async () => {
        await assertSucceeds(confirmWriting('teacher-a'));
        const stored = await getDoc(doc(db('student-a'), 'writing_confirmations', 'writing-a'));
        assert.equal(stored.data().teacherUid, 'teacher-a');
        await assertFails(updateDoc(doc(db('teacher-a'), 'writings', 'writing-a'), { content: '교사가 원문을 바꿈' }));
    });
    it('다른 지점 교사·대기 교사·미승인 교사는 확인할 수 없다', async () => {
        for (const uid of ['teacher-b', 'pending', 'legacy']) await assertFails(confirmWriting(uid));
    });
    it('다른 교사 이름·UID로 확인 기록을 위조하지 못한다', async () => {
        await assertFails(confirmWriting('teacher-a', 'writing-a', { teacherUid: 'teacher-b' }));
        await assertFails(confirmWriting('teacher-a', 'writing-a', { teacherName: '다른 교사' }));
    });
    it('보호된 기록 없이 확인 플래그만 저장하지 못한다', async () => {
        await assertFails(updateDoc(doc(db('teacher-a'), 'writings', 'writing-a'), { status: 'TEACHER_CONFIRMED', teacherComment: '확인', confirmedByUid: 'teacher-a' }));
    });
    it('교사 확인 뒤 학생은 AI 재분석으로 확인을 취소하거나 원문·지점을 바꾸지 못한다', async () => {
        await assertSucceeds(confirmWriting('teacher-a'));
        await assertFails(updateDoc(doc(db('student-a'), 'writings', 'writing-a'), { status: 'AI_REVIEWED', aiReview: {} }));
        await assertFails(updateDoc(doc(db('student-a'), 'writings', 'writing-a'), { content: '수정된 원문' }));
        await assertFails(updateDoc(doc(db('student-a'), 'writings', 'writing-a'), { academyId: 'academy-b' }));
    });
    it('학생은 글을 다른 학생이나 다른 지점으로 생성하지 못한다', async () => {
        await assertFails(setDoc(doc(db('student-a'), 'writings', 'wrong-owner'), writing('wrong-owner', 'student-b')));
        await assertFails(setDoc(doc(db('student-a'), 'writings', 'wrong-academy'), writing('wrong-academy', 'student-a', 'academy-b')));
    });
});

describe('상담·독서·결과 메모·원장 권한', () => {
    it('상담 접수·배정·완료는 브라우저의 학생·교사·관리자가 직접 기록하지 못한다', async () => {
        const request = { id: 'new-consult', studentUid: 'student-a', studentName: '학생', academyId: 'academy-a', status: 'PENDING', requestedAt: '2026-10-09' };
        await assertFails(setDoc(doc(db('student-a'), 'consultation_requests', request.id), request));
        await assertFails(setDoc(doc(db('student-a'), 'consultation_requests', 'other'), { ...request, id: 'other', academyId: 'academy-b' }));
        await assertFails(updateDoc(doc(db('student-a'), 'consultation_requests', request.id), { status: 'DONE' }));
        for (const uid of ['student-a', 'teacher-a', 'admin']) {
            await assertFails(updateDoc(doc(db(uid), 'consultation_requests', 'consult-a'), { status: 'DONE' }));
            await assertFails(setDoc(doc(db(uid), 'consultation_states', 'student-a'), { requestId: 'fake' }));
        }
        await assertFails(getDoc(doc(db('student-a'), 'consultation_states', 'student-a')));
        await assertFails(updateDoc(doc(db('teacher-a'), 'consultation_requests', request.id), { academyId: 'academy-b' }));
    });
    it('독서 기록의 작성자와 지점을 바꾸지 못한다', async () => {
        await assertFails(updateDoc(doc(db('student-a'), 'reading_logs', 'reading-a'), { studentUid: 'student-b' }));
        await assertFails(updateDoc(doc(db('student-a'), 'reading_logs', 'reading-a'), { academyId: 'academy-b' }));
    });
    it('교사는 자기 지점 결과에 메모만 추가하고 점수를 바꾸지 못한다', async () => {
        await assertSucceeds(updateDoc(doc(db('teacher-a'), 'users', 'student-a'), { 'testResult.teacherNote': '새 관찰 메모' }));
        await assertFails(updateDoc(doc(db('teacher-a'), 'users', 'student-a'), { 'testResult.totalScore': 100 }));
        await assertFails(updateDoc(doc(db('teacher-a'), 'users', 'student-b'), { 'testResult.teacherNote': '타 지점 메모' }));
        await assertFails(updateDoc(doc(db('student-a'), 'users', 'student-a'), { 'testResult.teacherNote': '학생이 쓴 교사 메모' }));
    });
    it('학생은 점수·응시 이력·새 결과를 직접 저장하지 못한다', async () => {
        await assertFails(updateDoc(doc(db('student-a'), 'users', 'student-a'), { testResult: { generatedAt: 'new-result', totalScore: 80, teacherNote: '교사가 남긴 메모' } }));
        await assertFails(updateDoc(doc(db('student-a'), 'users', 'student-a'), { testResult: { generatedAt: 'new-result', totalScore: 80 }, testHistory: [] }));
        await assertFails(updateDoc(doc(db('student-a'), 'users', 'student-a'), { testHistory: [{ totalScore: 100 }] }));
        await assertFails(updateDoc(doc(db('admin'), 'users', 'student-a'), { 'testResult.totalScore': 100 }));
    });
    it('원장은 소속 학생의 과정과 같은 지점 담당교사를 변경하지만 소속·역할은 바꾸지 못한다', async () => {
        await assertSucceeds(updateDoc(doc(db('director'), 'users', 'student-a'), { program: { name: '과정' }, assignedTeacherId: 'teacher-a' }));
        await assertFails(updateDoc(doc(db('director'), 'users', 'student-a'), { academyId: 'academy-b' }));
        await assertFails(updateDoc(doc(db('director'), 'users', 'student-a'), { role: 'TEACHER' }));
        await assertFails(updateDoc(doc(db('director'), 'users', 'student-a'), { assignedTeacherId: 'teacher-b' }));
    });
    it('시험 로그의 작성자를 변경하지 못한다', async () => {
        await assertFails(updateDoc(doc(db('student-a'), 'test_sessions', 'attempt-a'), { summary: { totalScore: 80 } }));
        await assertFails(updateDoc(doc(db('student-a'), 'test_sessions', 'attempt-a'), { userId: 'student-b' }));
        await assertFails(getDoc(doc(db('teacher-a'), 'test_sessions', 'attempt-b')));
    });
});

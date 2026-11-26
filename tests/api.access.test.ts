import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { user } from './trustFixtures';
const mocks = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), setDoc: vi.fn(), create: vi.fn(), signOut: vi.fn(),
    rollback: vi.fn(), transaction: vi.fn(), get: vi.fn(), update: vi.fn(), set: vi.fn(), remove: vi.fn(), auth: { currentUser: { uid: 'actor' } } }));
vi.mock('../services/firebase', () => ({ auth: mocks.auth, db: {} }));
vi.mock('firebase/auth', () => ({ createUserWithEmailAndPassword: mocks.create, signOut: mocks.signOut, deleteUser: mocks.rollback,
    onAuthStateChanged: vi.fn(), signInWithEmailAndPassword: vi.fn() }));
vi.mock('firebase/firestore', () => ({
    doc: (_db: unknown, collection: string, id: string) => `${collection}/${id}`, collection: (_db: unknown, name: string) => name,
    getDoc: mocks.getDoc, getDocs: mocks.getDocs, setDoc: mocks.setDoc, updateDoc: vi.fn(), deleteDoc: vi.fn(),
    query: (collection: string, ...where: unknown[]) => ({ collection, where }), where: (...args: unknown[]) => args,
    runTransaction: mocks.transaction, serverTimestamp: () => 'SERVER_TIME', writeBatch: vi.fn(), onSnapshot: vi.fn(),
}));
import { AcademyService, AuthService, WritingService } from '../services/api';
const snap = (data: object | null, id = 'target') => ({ id, exists: () => data !== null, data: () => data });
beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.create.mockResolvedValue({ user: { uid: 'new-uid' } });
    mocks.rollback.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue(undefined);
    mocks.transaction.mockImplementation(async (_db, action) => action({ get: mocks.get, update: mocks.update, set: mocks.set, delete: mocks.remove }));
});
afterEach(() => vi.restoreAllMocks());

describe('실제 가입·승인 서비스', () => {
    it('교사 가입은 계정 생성 후 대기 프로필만 저장하고 로그아웃한다', async () => {
        mocks.setDoc.mockImplementation(async () => { expect(AuthService.isSignupInProgress()).toBe(true); });
        await expect(AuthService.signup({ ...user, role: 'TEACHER', academyId: 'academy-a', academyJoinCode: 'code_a', teacherApproval: 'APPROVED', isAcademyAdmin: true })).resolves.toBe(true);
        expect(mocks.setDoc).toHaveBeenCalledWith('users/new-uid', expect.objectContaining({ academyId: '', requestedAcademyId: 'academy-a', teacherApproval: 'PENDING', isAcademyAdmin: false }));
        expect(mocks.setDoc.mock.calls[0][1]).not.toHaveProperty('password');
        expect(mocks.signOut).toHaveBeenCalledOnce();
        expect(AuthService.isSignupInProgress()).toBe(false);
    });
    it('대기 프로필 저장 실패 시 방금 만든 인증 계정을 되돌린다', async () => {
        mocks.setDoc.mockRejectedValue(new Error('permission denied'));
        await expect(AuthService.signup(user)).rejects.toThrow('회원 정보 저장');
        expect(mocks.rollback).toHaveBeenCalledWith({ uid: 'new-uid' });
        expect(AuthService.isSignupInProgress()).toBe(false);
    });
    it('기존 교사의 프로필 승인 값 대신 실제 승인 문서를 조회한다', async () => {
        mocks.getDoc.mockResolvedValueOnce(snap({ ...user, role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'APPROVED' }, 'teacher'))
            .mockResolvedValueOnce(snap(null));
        expect(await AuthService.getUserByUid('teacher')).toMatchObject({ teacherApproval: 'PENDING' });
        expect(mocks.getDoc).toHaveBeenLastCalledWith('teacher_approvals/teacher');
    });
    it('본부 승인은 프로필과 보호된 승인 기록을 한 번에 저장한다', async () => {
        mocks.getDoc.mockResolvedValue(snap({ role: 'ADMIN' }));
        mocks.get.mockResolvedValue(snap({}));
        expect(await AuthService.updateUser({ ...user, uid: 'teacher', role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'APPROVED', isAcademyAdmin: true })).toBe(true);
        expect(mocks.set).toHaveBeenCalledWith('teacher_approvals/teacher', { academyId: 'academy-a', active: true, approvedBy: 'actor', approvedAt: 'SERVER_TIME' });
        expect(mocks.update).toHaveBeenCalledWith('users/teacher', expect.objectContaining({ isAcademyAdmin: true }));
        expect(mocks.update.mock.calls[0][1]).not.toHaveProperty('password');
    });
    it('승인 취소 시 보호된 기록과 원장 권한을 함께 없앤다', async () => {
        mocks.getDoc.mockResolvedValue(snap({ role: 'ADMIN' }));
        mocks.get.mockResolvedValue(snap({}));
        expect(await AuthService.updateUser({ ...user, uid: 'teacher', role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'REJECTED', isAcademyAdmin: true })).toBe(true);
        expect(mocks.remove).toHaveBeenCalledWith('teacher_approvals/teacher');
        expect(mocks.update.mock.calls[0][1].isAcademyAdmin).toBe(false);
    });
    it('교사는 다른 계정의 승인을 발급할 수 없다', async () => {
        mocks.getDoc.mockResolvedValue(snap({ role: 'TEACHER', isAcademyAdmin: true }));
        expect(await AuthService.updateUser({ ...user, role: 'TEACHER', teacherApproval: 'APPROVED', academyId: 'academy-a' })).toBe(false);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
describe('지점 가입 코드와 실제 교사 확인 저장', () => {
    it('가입 코드 조회 시 지점 목록을 검색하지 않고 해당 코드만 읽는다', async () => {
        mocks.getDoc.mockResolvedValue(snap({ active: true, academyId: 'academy-a', name: '예시', region: '서울' }));
        expect(await AcademyService.validateAcademyCode(' code_a ')).toMatchObject({ id: 'academy-a' });
        expect(mocks.getDoc).toHaveBeenCalledWith('academy_join_codes/CODE_A');
        expect(mocks.getDocs).not.toHaveBeenCalled();
    });
    it('기존 코드 목록 조회가 실패하면 연결 성공으로 보고하지 않는다', async () => {
        mocks.getDoc.mockResolvedValue(snap({ role: 'ADMIN' }));
        mocks.getDocs.mockRejectedValue(new Error('offline'));
        await expect(AcademyService.prepareExistingJoinCodes()).rejects.toThrow('offline');
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
    it('교사 확인의 이름·학생·지점을 입력값 대신 실제 문서에서 가져온다', async () => {
        mocks.get.mockImplementation(async (ref: string) => ref === 'users/actor' ? snap({ name: '실제 교사' }) : snap({ studentUid: 'student-a', academyId: 'academy-a' }));
        expect(await WritingService.confirm('writing-a', ' 확인 의견 ', '사칭 이름')).toBe(true);
        expect(mocks.set).toHaveBeenCalledWith('writing_confirmations/writing-a', {
            writingId: 'writing-a', studentUid: 'student-a', academyId: 'academy-a', teacherUid: 'actor', teacherName: '실제 교사', comment: '확인 의견', confirmedAt: 'SERVER_TIME',
        });
        expect(mocks.update).toHaveBeenCalledWith('writings/writing-a', expect.objectContaining({ confirmedBy: '실제 교사', confirmedByUid: 'actor' }));
    });
    it('교사 확인 저장이 거부되면 성공으로 반환하지 않는다', async () => {
        mocks.transaction.mockRejectedValue(new Error('permission denied'));
        expect(await WritingService.confirm('writing-a', '확인 의견')).toBe(false);
    });
});

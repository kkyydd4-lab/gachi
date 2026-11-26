import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { user } from './trustFixtures';
const mocks = vi.hoisted(() => ({ authCallback: null as any, accessCallback: null as any,
    getUser: vi.fn(), signup: vi.fn(), logout: vi.fn(), stopAccess: vi.fn() }));
vi.mock('../services/api', () => ({ AuthService: {
    onAuthStateChanged: (callback: unknown) => { mocks.authCallback = callback; return () => {}; },
    getUserByUid: mocks.getUser, isSignupInProgress: mocks.signup, logout: mocks.logout,
    watchUserAccess: (_uid: string, callback: unknown) => { mocks.accessCallback = callback; return mocks.stopAccess; },
} }));
beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); localStorage.clear(); mocks.logout.mockResolvedValue(undefined); mocks.signup.mockReturnValue(false); });
afterEach(() => localStorage.clear());
const init = async () => {
    const { useAuthStore } = await import('../stores/useAuthStore');
    await useAuthStore.getState().initAuth();
    return useAuthStore;
};
describe('로그인 상태와 승인 변경의 동기화', () => {
    it('가입 중 프로필 생성 전 인증 알림을 받아도 계정을 로그아웃시키지 않는다', async () => {
        const store = await init();
        mocks.signup.mockReturnValue(true);
        await mocks.authCallback({ uid: 'new-account' });
        expect(mocks.getUser).not.toHaveBeenCalled();
        expect(mocks.logout).not.toHaveBeenCalled();
        expect(store.getState().user).toBeNull();
    });
    it('본부 승인 취소를 화면과 저장된 세션에 반영한다', async () => {
        const store = await init();
        const teacher = { ...user, role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'APPROVED' };
        mocks.getUser.mockResolvedValue(teacher);
        await mocks.authCallback({ uid: user.uid });
        mocks.accessCallback({ ...teacher, teacherApproval: 'PENDING' });
        expect(store.getState().user?.teacherApproval).toBe('PENDING');
        expect(JSON.parse(localStorage.getItem('literacy_session')!).teacherApproval).toBe('PENDING');
    });
    it('로그아웃 이후 뒤늦은 프로필 응답으로 다시 로그인시키지 않는다', async () => {
        const store = await init();
        let resolve!: (value: unknown) => void;
        mocks.getUser.mockReturnValue(new Promise(r => { resolve = r; }));
        const pending = mocks.authCallback({ uid: user.uid });
        store.getState().logout();
        resolve(user);
        await pending;
        expect(store.getState().user).toBeNull();
        expect(store.getState().isLoading).toBe(false);
        expect(localStorage.getItem('literacy_session')).toBeNull();
    });
    it('다른 계정의 권한 확인 중에는 이전 계정 화면을 표시하지 않는다', async () => {
        const store = await init();
        mocks.getUser.mockResolvedValue(user);
        await mocks.authCallback({ uid: user.uid });
        let resolve!: (value: unknown) => void;
        mocks.getUser.mockReturnValue(new Promise(r => { resolve = r; }));
        const pending = mocks.authCallback({ uid: 'second-account' });
        expect(store.getState().user).toBeNull();
        expect(store.getState().isLoading).toBe(true);
        resolve({ ...user, uid: 'second-account' });
        await pending;
        expect(store.getState().user?.uid).toBe('second-account');
    });
});

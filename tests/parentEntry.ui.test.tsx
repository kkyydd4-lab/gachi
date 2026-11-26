import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { user } from './trustFixtures';

const mocks = vi.hoisted(() => ({ signup: vi.fn(), login: vi.fn(), code: vi.fn(), ready: false,
    state: { user: null as any, isLoading: false, login: vi.fn(), logout: vi.fn(), initAuth: vi.fn(), updateUser: vi.fn() } }));
vi.mock('../services/api', () => ({ AuthService: { signup: mocks.signup, login: mocks.login }, AcademyService: { validateAcademyCode: mocks.code } }));
vi.mock('../data/parentEntryPolicy', () => ({ isParentSignupReady: () => mocks.ready,
    parentEntryPolicy: { version: 'test-policy-v1', retention: '', privacyContact: '', privacyPolicyUrl: '' } }));
vi.mock('../stores/useAuthStore', () => ({ useAuthStore: () => mocks.state }));
vi.mock('../components/ReportView', () => ({ default: () => <div>REPORT</div> }));
vi.mock('../components/DiagnosticView', () => ({ default: () => <div>DIAGNOSTIC</div> }));
vi.mock('../components/AdminView', () => ({ default: () => <div>ADMIN</div> }));
vi.mock('../components/TeacherDashboard', () => ({ default: () => <div>TEACHER</div> }));
vi.mock('../components/WritingView', () => ({ default: () => <div>WRITING</div> }));
vi.mock('../components/ReadingLogView', () => ({ default: () => <div>READING</div> }));
vi.mock('../components/print/PrintView', () => ({ default: () => <div>PRINT</div> }));
import App from '../App';
import ParentSignupView from '../components/ParentSignupView';
import LoginView from '../components/LoginView';

beforeEach(() => { vi.clearAllMocks(); mocks.ready = false; mocks.state.user = null;
    mocks.signup.mockResolvedValue(true); mocks.login.mockResolvedValue(user); });
afterEach(cleanup);
const showSignup = (onLogin = vi.fn()) => render(<MemoryRouter><ParentSignupView onLogin={onLogin} /></MemoryRouter>);
const next = () => {
    fireEvent.change(screen.getByLabelText('자녀 이름'), { target: { value: ' 예시 자녀 ' } });
    fireEvent.change(screen.getByLabelText('자녀 학년'), { target: { value: '초등 3학년' } });
    fireEvent.click(screen.getByRole('button', { name: '계정 정보로 다음' }));
};
const account = () => {
    fireEvent.change(screen.getByLabelText('아이디'), { target: { value: 'Parent_123' } });
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'test-only-secret' } });
    fireEvent.click(screen.getByLabelText('저는 자녀의 법정대리인으로 가입 내용을 확인합니다.'));
    fireEvent.click(screen.getByLabelText('[필수] 읽기 평가를 위한 개인정보 수집·이용에 동의합니다.'));
};

describe('학부모 첫 방문과 업무용 경로 분리', () => {
    it('익명 첫 화면에서 평가 범위와 준비 절차를 보고 자녀 가입으로 이동한다', () => {
        render(<MemoryRouter><App /></MemoryRouter>);
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('우리 아이는 글을');
        expect(screen.getByText('등수·백분위는 제공하지 않습니다.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('link', { name: '자녀 읽기 평가 준비하기' }));
        expect(screen.getByRole('heading', { name: '자녀 읽기 평가 준비' })).toBeInTheDocument();
        expect(screen.queryByText('회원 유형')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('학교명')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('학부모 연락처')).not.toBeInTheDocument();
    });
    it('교사 가입에는 학생 유형 선택이 없고 본부 승인 안내를 표시한다', () => {
        render(<MemoryRouter initialEntries={['/staff/signup']}><App /></MemoryRouter>);
        expect(screen.getByRole('heading', { name: '교사 가입 요청' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '학생' })).not.toBeInTheDocument();
        expect(screen.getByText(/교사 가입은 본부 승인 후/)).toBeInTheDocument();
    });
    it.each([['/login?next=diagnostic', 'DIAGNOSTIC'], ['/login', 'REPORT'], ['/login?next=https://example.com', 'REPORT']])('학생 로그인 목적을 안전한 내부 경로로 이어준다: %s', async (path, target) => {
        mocks.state.login.mockImplementation(value => { mocks.state.user = value; });
        render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
        fireEvent.change(screen.getByLabelText('아이디'), { target: { value: 'example' } });
        fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'test-only-secret' } });
        fireEvent.click(screen.getByRole('button', { name: '로그인' }));
        expect(await screen.findByText(target)).toBeInTheDocument();
    });
    it.each(['/learning', '/writing', '/reading'])('진단 동의만 있는 계정은 학습 기능으로 진입하지 않는다: %s', async path => {
        mocks.state.user = { ...user, consentScope: 'DIAGNOSTIC_V1' };
        render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
        expect(await screen.findByText('REPORT')).toBeInTheDocument();
        expect(screen.queryByText(/^(WRITING|READING)$/)).not.toBeInTheDocument();
    });
    it('가입 주소에 직접 들어와도 성공 후 평가로 이동한다', async () => {
        mocks.ready = true; mocks.state.login.mockImplementation(value => { mocks.state.user = value; });
        render(<MemoryRouter initialEntries={['/signup']}><App /></MemoryRouter>);
        next(); account(); fireEvent.click(screen.getByRole('button', { name: '계정 만들고 평가로 이동' }));
        expect(await screen.findByText('DIAGNOSTIC')).toBeInTheDocument();
    });
});

describe('최소 정보 가입과 실패 복구', () => {
    it('정책이 미확정이면 동의해도 새 계정을 만들지 않는다', () => {
        showSignup(); next(); account();
        expect(screen.getByRole('button', { name: '온라인 가입 준비 중' })).toBeDisabled();
        fireEvent.submit(screen.getByRole('button', { name: '온라인 가입 준비 중' }).closest('form')!);
        expect(mocks.signup).not.toHaveBeenCalled();
        expect(mocks.login).not.toHaveBeenCalled();
    });
    it('이름·학년을 유지하고 필수 동의 전에는 계정을 만들지 않는다', () => {
        mocks.ready = true; showSignup(); next();
        expect(screen.getByRole('button', { name: '계정 만들고 평가로 이동' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: '자녀 정보 수정' }));
        expect(screen.getByLabelText('자녀 이름')).toHaveValue(' 예시 자녀 ');
        expect(screen.getByLabelText('자녀 학년')).toHaveValue('초등 3학년');
    });
    it('연락처·학교·지점 없이 가입하고 같은 입력으로 로그인한다', async () => {
        mocks.ready = true; const onLogin = vi.fn(); showSignup(onLogin); next(); account();
        fireEvent.click(screen.getByRole('button', { name: '계정 만들고 평가로 이동' }));
        await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user));
        expect(mocks.signup).toHaveBeenCalledWith(expect.objectContaining({ name: '예시 자녀', grade: '초등 3학년', id: 'parent_123',
            role: 'STUDENT', school: '', phone: '', parentPhone: '', academyId: '', consentScope: 'DIAGNOSTIC_V1', consentVersion: 'test-policy-v1', guardianDeclaredAt: expect.any(String) }));
        expect(mocks.code).not.toHaveBeenCalled();
        expect(mocks.login).toHaveBeenCalledWith('parent_123', 'test-only-secret');
    });
    it('입력한 지점 코드가 틀리면 계정을 만들지 않고 입력을 보존한다', async () => {
        mocks.ready = true; mocks.code.mockResolvedValue(null); showSignup();
        fireEvent.change(screen.getByLabelText('지점 코드'), { target: { value: 'bad_code' } });
        next(); account(); fireEvent.click(screen.getByRole('button', { name: '계정 만들고 평가로 이동' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('지점 코드를 다시 확인');
        expect(mocks.signup).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: '자녀 정보 수정' }));
        expect(screen.getByLabelText('지점 코드')).toHaveValue('bad_code');
    });
    it('선택 지점 코드는 검증된 실제 지점으로만 연결한다', async () => {
        mocks.ready = true; mocks.code.mockResolvedValue({ id: 'academy-verified' });
        showSignup(); fireEvent.change(screen.getByLabelText('지점 코드'), { target: { value: ' join_a ' } });
        next(); account(); fireEvent.click(screen.getByRole('button', { name: '계정 만들고 평가로 이동' }));
        await waitFor(() => expect(mocks.signup).toHaveBeenCalledWith(expect.objectContaining({ academyId: 'academy-verified', academyJoinCode: 'JOIN_A' })));
        expect(mocks.code).toHaveBeenCalledWith('JOIN_A');
    });
    it('가입 성공 후 로그인 실패는 가입 중복 없이 로그인만 재시도한다', async () => {
        mocks.ready = true; mocks.login.mockRejectedValueOnce(new Error('연결 실패')).mockResolvedValueOnce(user);
        const onLogin = vi.fn(); showSignup(onLogin); next(); account();
        fireEvent.click(screen.getByRole('button', { name: '계정 만들고 평가로 이동' }));
        const retry = await screen.findByRole('button', { name: '로그인 다시 시도' });
        fireEvent.click(retry);
        await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user));
        expect(mocks.signup).toHaveBeenCalledOnce(); expect(mocks.login).toHaveBeenCalledTimes(2);
    });
    it('가입 응답 대기 중 반복 제출을 한 요청으로 제한한다', async () => {
        mocks.ready = true; let resolve!: (value: boolean) => void;
        mocks.signup.mockReturnValue(new Promise<boolean>(done => { resolve = done; }));
        showSignup(); next(); account();
        const form = screen.getByRole('button', { name: '계정 만들고 평가로 이동' }).closest('form')!;
        fireEvent.submit(form); fireEvent.submit(form);
        expect(mocks.signup).toHaveBeenCalledOnce();
        resolve(true); await waitFor(() => expect(mocks.login).toHaveBeenCalledOnce());
    });
    it('로그인 응답 대기 중 반복 제출을 한 요청으로 제한한다', async () => {
        let resolve!: (value: typeof user) => void;
        mocks.login.mockReturnValue(new Promise<typeof user>(done => { resolve = done; }));
        const onLogin = vi.fn(); render(<MemoryRouter><LoginView onLogin={onLogin} onGoSignup={() => {}} /></MemoryRouter>);
        fireEvent.change(screen.getByLabelText('아이디'), { target: { value: 'example' } });
        fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'test-only-secret' } });
        const form = screen.getByRole('button', { name: '로그인' }).closest('form')!;
        fireEvent.submit(form); fireEvent.submit(form); expect(mocks.login).toHaveBeenCalledOnce();
        resolve(user); await waitFor(() => expect(onLogin).toHaveBeenCalledWith(user));
    });
});

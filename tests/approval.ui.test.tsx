import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { user } from './trustFixtures';
const state = vi.hoisted(() => ({ user: null as any, isLoading: false, login: vi.fn(), logout: vi.fn(), initAuth: vi.fn(), updateUser: vi.fn() }));
vi.mock('../stores/useAuthStore', () => ({ useAuthStore: () => state }));
vi.mock('../services/api', () => ({ AuthService: { getUserByUid: vi.fn() } }));
vi.mock('../components/LoginView', () => ({ default: () => <div>LOGIN</div> }));
vi.mock('../components/SignupView', () => ({ default: () => <div>SIGNUP</div> }));
vi.mock('../components/ReportView', () => ({ default: () => <div>REPORT</div> }));
vi.mock('../components/DiagnosticView', () => ({ default: () => <div>DIAGNOSTIC</div> }));
vi.mock('../components/AdminView', () => ({ default: () => <div>ADMIN</div> }));
vi.mock('../components/TeacherDashboard', () => ({ default: () => <div>TEACHER</div> }));
vi.mock('../components/WritingView', () => ({ default: () => <div>WRITING</div> }));
vi.mock('../components/ReadingLogView', () => ({ default: () => <div>READING</div> }));
vi.mock('../components/CareerView', () => ({ default: () => <div>CAREER</div> }));
vi.mock('../components/print/PrintView', () => ({ default: () => <div>PRINT</div> }));
import App from '../App';
import UserEditModal from '../components/admin/UserEditModal';
afterEach(() => cleanup());
describe('승인 대기 교사의 직접 주소 접근', () => {
    it.each(['/teacher', '/admin', '/diagnostic', '/report', '/writing', '/reading', '/career', '/print/form-a'])('%s에서도 승인 안내만 표시한다', path => {
        state.user = { ...user, role: 'TEACHER', requestedAcademyId: 'academy-a', teacherApproval: 'PENDING' };
        render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
        expect(screen.getByRole('heading', { name: '교사 이용 승인을 기다리고 있습니다' })).toBeInTheDocument();
        expect(screen.queryByText(/^(TEACHER|ADMIN|REPORT|WRITING|READING|CAREER|DIAGNOSTIC|PRINT)$/)).not.toBeInTheDocument();
    });
    it('승인이 취소되면 열린 교사 화면도 승인 안내로 바뀐다', () => {
        state.user = { ...user, role: 'TEACHER', academyId: 'academy-a', teacherApproval: 'APPROVED' };
        const view = render(<MemoryRouter initialEntries={['/teacher']}><App /></MemoryRouter>);
        expect(screen.getByText('TEACHER')).toBeInTheDocument();
        state.user = { ...state.user, teacherApproval: 'PENDING' };
        view.rerender(<MemoryRouter initialEntries={['/teacher']}><App /></MemoryRouter>);
        expect(screen.queryByText('TEACHER')).not.toBeInTheDocument();
        expect(screen.getByRole('heading')).toHaveTextContent('승인');
    });
});
describe('본부의 명시적인 교사 승인', () => {
    it('희망 지점은 보여주되 저장만으로 교사 승인을 하지 않는다', () => {
        const save = vi.fn();
        render(<UserEditModal user={{ ...user, role: 'TEACHER', academyId: '', requestedAcademyId: 'academy-a', teacherApproval: 'PENDING' }}
            academies={[{ id: 'academy-a', name: '예시', region: '서울', code: 'CODE_A', createdAt: '' }]} onClose={() => {}} onSave={save} />);
        expect(screen.getByLabelText('소속 학원')).toHaveValue('academy-a');
        expect(screen.getByLabelText('학원 원장님 권한 부여')).toBeDisabled();
        fireEvent.click(screen.getByText('저장하기'));
        expect(save.mock.calls[0][0].teacherApproval).toBe('PENDING');
    });
    it('소속 없는 교사를 승인으로 선택하면 저장을 차단한다', () => {
        const save = vi.fn();
        render(<UserEditModal user={{ ...user, role: 'TEACHER', academyId: '', teacherApproval: 'PENDING' }} academies={[]} onClose={() => {}} onSave={save} />);
        fireEvent.change(screen.getByLabelText('교사 이용 승인'), { target: { value: 'APPROVED' } });
        expect(screen.getByText('저장하기')).toBeDisabled();
        fireEvent.click(screen.getByText('저장하기'));
        expect(save).not.toHaveBeenCalled();
    });
});

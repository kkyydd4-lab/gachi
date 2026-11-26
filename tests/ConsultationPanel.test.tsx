import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { user } from './trustFixtures';
const api = vi.hoisted(() => ({ directory: vi.fn(), status: vi.fn(), create: vi.fn() }));
vi.mock('../services/consultations', () => ({ ConsultationApi: api }));
import ConsultationPanel from '../components/ConsultationPanel';
beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); api.directory.mockResolvedValue([{ id: 'academy-a', name: '가치인 예시 지점', region: '예시' }]); api.status.mockResolvedValue(null); });
afterEach(cleanup);
describe('학부모 상담 접수', () => {
    it('동의 후 희망 지점·연락처로 신청하고 저장된 접수 상태를 보여준다', async () => {
        api.create.mockResolvedValue({ id: 'request', status: 'PENDING', academyId: '', studentUid: user.uid, requestedAt: '2026-10-09T00:00:00Z', contactPhone: '010-1234-5678' });
        render(<ConsultationPanel user={user} />);
        const phone = await screen.findByLabelText('연락받을 보호자 전화번호');
        fireEvent.change(phone, { target: { value: '010-1234-5678' } });
        fireEvent.change(screen.getByLabelText('희망 지점 (선택)'), { target: { value: 'academy-a' } });
        expect(screen.getByRole('button', { name: '상담 신청하기' })).toBeDisabled();
        fireEvent.click(screen.getByRole('checkbox'));
        fireEvent.click(screen.getByRole('button', { name: '상담 신청하기' }));
        await screen.findByText('본부 접수 완료 · 담당자 배정 대기');
        expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ sharingConsent: true, preferredAcademyId: 'academy-a', contactPhone: '010-1234-5678' }));
        expect(screen.queryByRole('button', { name: '상담 신청하기' })).not.toBeInTheDocument();
    });
    it('접수를 확인하지 못했을 때 완료를 표시하지 않고 같은 요청 ID로 재시도한다', async () => {
        api.create.mockRejectedValue(new Error('접수를 확인하지 못했습니다.'));
        render(<ConsultationPanel user={user} />);
        fireEvent.change(await screen.findByLabelText('연락받을 보호자 전화번호'), { target: { value: '010-1234-5678' } });
        fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(screen.getByRole('button', { name: '상담 신청하기' }));
        await screen.findByRole('alert');
        fireEvent.click(screen.getByRole('button', { name: '상담 신청하기' }));
        await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
        expect(api.create.mock.calls[0][0].requestId).toBe(api.create.mock.calls[1][0].requestId);
        expect(screen.queryByText('본부 접수 완료 · 담당자 배정 대기')).not.toBeInTheDocument();
    });
    it('상태 조회 실패를 상담 없음으로 표시하지 않는다', async () => {
        api.status.mockRejectedValue(new Error('offline'));
        render(<ConsultationPanel user={user} />);
        await screen.findByRole('alert');
        expect(screen.queryByRole('button', { name: '상담 신청하기' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: '다시 확인' })).toBeInTheDocument();
    });
    it('접수 응답을 놓친 뒤 완료된 상담이 있어도 새 신청에는 새로운 요청 ID를 쓴다', async () => {
        sessionStorage.setItem(`consultation_request_v1:${user.uid}`, 'previous_uncertain_request');
        api.status.mockResolvedValue({ id: 'previous_uncertain_request', status: 'DONE', academyId: '', requestedAt: '2026-10-09', sharingConsentAt: '2026-10-09' });
        api.create.mockRejectedValue(new Error('접수를 확인하지 못했습니다.'));
        render(<ConsultationPanel user={user} />);
        fireEvent.click(await screen.findByRole('button', { name: '새 상담 신청' }));
        fireEvent.change(screen.getByLabelText('연락받을 보호자 전화번호'), { target: { value: '010-1234-5678' } });
        fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(screen.getByRole('button', { name: '상담 신청하기' }));
        await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
        expect(api.create.mock.calls[0][0].requestId).not.toBe('previous_uncertain_request');
        await screen.findByRole('alert');
        expect(sessionStorage.getItem(`consultation_request_v1:${user.uid}`)).toBe(api.create.mock.calls[0][0].requestId);
    });
});

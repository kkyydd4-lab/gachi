import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { authored, authoredState, withShort } from './assessmentAuthoringFixtures';
const api = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), approve: vi.fn(), archive: vi.fn() }));
vi.mock('../services/assessmentAuthoring', () => ({ AssessmentAuthoringService: api }));
import AssessmentAuthoringPanel from '../components/admin/AssessmentAuthoringPanel';
beforeEach(() => { vi.clearAllMocks(); api.save.mockImplementation(async input => authoredState(input.package)); api.approve.mockResolvedValue(authoredState(authored(), 'APPROVED')); });
afterEach(cleanup);
const preview = (value = authored()) => {
    fireEvent.change(screen.getByLabelText('GPT가 작성한 최종 JSON'), { target: { value: JSON.stringify(value) } });
    fireEvent.click(screen.getByRole('button', { name: '미리보기와 검사' }));
    fireEvent.click(screen.getByText(/지문 1 문항 1 · 사실적 이해 · 정답 1 · 펼쳐서 검토/));
};
const allChecks = () => screen.getAllByRole('checkbox').forEach(box => fireEvent.click(box));
describe('GPT 초안 검토 화면', () => {
    it('가져온 초안은 직접 검토 체크 후에만 승인할 수 있다', async () => {
        render(<AssessmentAuthoringPanel />); preview(withShort());
        const approve = screen.getByRole('button', { name: '직접 검토한 원본 승인' }); expect(approve).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: '검토 대기 초안 저장' })); await screen.findByText('저장 상태: 검토 대기'); expect(approve).toBeDisabled();
        allChecks(); expect(approve).not.toBeDisabled(); fireEvent.click(approve); await screen.findByText('저장 상태: 승인됨');
        expect(api.approve).toHaveBeenCalledWith(expect.objectContaining({ passageChecks: [true], questionChecks: [true], shortResponseChecked: true, warningsChecked: true }));
    });
    it('저장 실패 후 내용을 유지하고 같은 요청 번호로 재시도한다', async () => {
        api.save.mockRejectedValueOnce(new Error('연결 실패')); render(<AssessmentAuthoringPanel />); preview();
        const button = screen.getByRole('button', { name: '검토 대기 초안 저장' }); fireEvent.click(button); await screen.findByText('연결 실패');
        expect(screen.getByLabelText('지문 1 본문')).toHaveValue(authored().passages[0].content); fireEvent.click(button); await screen.findByText('저장 상태: 검토 대기');
        expect(api.save.mock.calls[0][0].requestId).toEqual(api.save.mock.calls[1][0].requestId);
    });
    it('검토 후 내용 변경은 확인 체크를 초기화하며 승인된 원본을 새 버전으로 저장한다', async () => {
        api.get.mockResolvedValue(authoredState(authored(), 'APPROVED')); render(<AssessmentAuthoringPanel sessionId="gpt_example" />);
        await screen.findByText('저장 상태: 승인됨'); fireEvent.click(screen.getByText(/지문 1 문항 1 · 사실적 이해 · 정답 1 · 펼쳐서 검토/)); allChecks();
        fireEvent.change(screen.getByLabelText('평가 제목'), { target: { value: '수정한 평가' } });
        screen.getAllByRole('checkbox').forEach(box => expect(box).not.toBeChecked());
        expect(screen.getByRole('button', { name: '직접 검토한 원본 승인' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: '수정본을 새 검토 대기로 저장' })); await screen.findByText('저장 상태: 검토 대기');
        expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ baseSessionId: 'gpt_example', package: expect.objectContaining({ title: '수정한 평가' }) }));
    });
    it('없는 인용은 저장을 막고 미리보기에서 수정할 수 있다', () => {
        const p = authored(); p.passages[0].questions[0].evidenceQuotes = ['없는 문장']; render(<AssessmentAuthoringPanel />); preview(p);
        const save = screen.getByRole('button', { name: '검토 대기 초안 저장' }); expect(save).toBeDisabled();
        fireEvent.change(screen.getByLabelText('지문 1 문항 1 지문 근거 인용'), { target: { value: authored().passages[0].questions[0].evidenceQuotes[0] } }); expect(save).not.toBeDisabled();
    });
    it('연속 저장 클릭은 하나의 서버 작업만 시작한다', async () => {
        let resolve!: (value: any) => void; api.save.mockReturnValue(new Promise(done => { resolve = done; }));
        render(<AssessmentAuthoringPanel />); preview(); const button = screen.getByRole('button', { name: '검토 대기 초안 저장' });
        fireEvent.click(button); fireEvent.click(button); expect(api.save).toHaveBeenCalledTimes(1);
        await act(async () => resolve(authoredState()));
    });
    it('느린 파일 읽기가 이후의 직접 입력을 덮어쓰지 않는다', async () => {
        let resolve!: (value: string) => void; const file = { size: 100, text: () => new Promise<string>(done => { resolve = done; }) };
        render(<AssessmentAuthoringPanel />); fireEvent.change(screen.getByLabelText('JSON 파일'), { target: { files: [file] } });
        fireEvent.change(screen.getByLabelText('GPT가 작성한 최종 JSON'), { target: { value: '사용자가 나중에 입력한 내용' } });
        await act(async () => resolve(JSON.stringify(authored()))); expect(screen.getByLabelText('GPT가 작성한 최종 JSON')).toHaveValue('사용자가 나중에 입력한 내용');
    });
});

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { shortSource, shortSubmission, shortTask } from './shortResponseFixtures';
import { RESPONSE_RUBRIC } from '../data/shortResponseRubric';
const api = vi.hoisted(() => ({ status: vi.fn(), submit: vi.fn(), queue: vi.fn(), review: vi.fn(), configuration: vi.fn(), configure: vi.fn() }));
vi.mock('../services/shortResponses', () => ({ ShortResponseService: api, ShortResponseRequestError: class extends Error {} }));
import ShortResponsePanel from '../components/report/ShortResponsePanel';
import ShortResponseReviewQueue from '../components/report/ShortResponseReviewQueue';
import ShortResponseSetup from '../components/admin/ShortResponseSetup';
beforeEach(() => { vi.clearAllMocks(); api.status.mockResolvedValue({ task: shortTask, submission: null }); api.queue.mockResolvedValue([shortSubmission]); });
afterEach(cleanup);
const renderPanel = () => render(<ShortResponsePanel attemptId={shortSubmission.attemptId} studentUid={shortSubmission.studentUid} canSubmit />);
const enter = async () => {
    fireEvent.click(await screen.findByRole('button', { name: '짧은 서술형 1문항 답해 보기' }));
    fireEvent.change(screen.getByLabelText('나의 설명'), { target: { value: shortSubmission.text } });
    fireEvent.click(screen.getByLabelText('혼자 작성했어요'));
};
describe('선택적 서술형 학부모 화면', () => {
    it('참여하지 않아도 결과를 볼 수 있고 원하면 1문항을 제출한다', async () => {
        api.submit.mockResolvedValue({ task: shortTask, submission: shortSubmission }); renderPanel();
        expect(await screen.findByText(/참여하지 않아도 객관식 결과와 상담/)).toBeInTheDocument();
        expect(screen.queryByLabelText('나의 설명')).not.toBeInTheDocument();
        await enter(); fireEvent.click(screen.getByRole('button', { name: '답변 제출' }));
        await screen.findByText('답변을 저장했습니다. 교사 확인 대기 중입니다.');
        expect(api.submit).toHaveBeenCalledWith({ attemptId: shortSubmission.attemptId, taskVersion: shortTask.version, text: shortSubmission.text, help: 'NONE' });
        expect(screen.queryByLabelText('나의 설명')).not.toBeInTheDocument();
    });
    it('도움 여부를 직접 선택하고 빈 답변은 제출하지 않는다', async () => {
        renderPanel(); fireEvent.click(await screen.findByRole('button', { name: '짧은 서술형 1문항 답해 보기' }));
        expect(screen.getByRole('button', { name: '답변 제출' })).toBeDisabled();
        fireEvent.change(screen.getByLabelText('나의 설명'), { target: { value: shortSubmission.text } });
        expect(screen.getByRole('button', { name: '답변 제출' })).toBeDisabled();
        fireEvent.click(screen.getByLabelText('입력만 도움받았어요'));
        expect(screen.getByRole('button', { name: '답변 제출' })).not.toBeDisabled();
    });
    it('잠시 넘어가도 이 화면의 입력 내용은 유지한다', async () => {
        renderPanel(); await enter(); fireEvent.click(screen.getByRole('button', { name: '지금은 넘어가기' }));
        fireEvent.click(screen.getByRole('button', { name: '짧은 서술형 1문항 답해 보기' }));
        expect(screen.getByLabelText('나의 설명')).toHaveValue(shortSubmission.text);
        expect(api.submit).not.toHaveBeenCalled();
    });
    it('저장 실패를 성공으로 표시하지 않고 원문을 유지하며 저장 여부를 복구한다', async () => {
        api.submit.mockRejectedValue(new Error('timeout')); renderPanel(); await enter();
        fireEvent.click(screen.getByRole('button', { name: '답변 제출' })); await screen.findByRole('alert');
        expect(screen.getByLabelText('나의 설명')).toHaveValue(shortSubmission.text);
        expect(screen.queryByText('답변을 저장했습니다. 교사 확인 대기 중입니다.')).not.toBeInTheDocument();
        api.status.mockResolvedValue({ task: shortTask, submission: shortSubmission });
        fireEvent.click(screen.getByRole('button', { name: '저장 여부와 질문 다시 확인' }));
        await screen.findByText('답변을 저장했습니다. 교사 확인 대기 중입니다.');
    });
    it('조회 실패를 미제출로 표시하지 않고 조회를 재시도할 수 있다', async () => {
        api.status.mockRejectedValue(new Error('unavailable')); renderPanel(); await screen.findByRole('alert');
        expect(screen.queryByRole('button', { name: '짧은 서술형 1문항 답해 보기' })).not.toBeInTheDocument();
        api.status.mockResolvedValue({ task: null, submission: null, unavailableReason: '검토된 과제가 아직 없습니다.' });
        fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' })); await screen.findByText('검토된 과제가 아직 없습니다.');
    });
    it('네 기준의 교사 의견만 표시하며 종합 능력 등급이나 재작성 기능을 만들지 않는다', async () => {
        api.status.mockResolvedValue({ task: shortTask, submission: { ...shortSubmission, revision: 1,
            review: { teacherName: '예시 교사', teacherUid: 'teacher-a', confirmedAt: '2026-10-09T02:00:00Z', comment: '행동을 근거로 마음의 변화를 설명했습니다.',
                criteria: RESPONSE_RUBRIC.map(r => ({ criterion: r.criterion, judgment: 'CONFIRMED', studentEvidence: '조각을 안전하게 치운 행동' })) } } });
        const view = renderPanel(); await screen.findByText('이 서술형 답변을 교사가 확인했습니다');
        expect(screen.getByText('근거 사용: 확인됨')).toBeInTheDocument();
        expect(view.container.textContent).not.toMatch(/종합 \d등급|총점 \d|교사 확인 완료 리포트/);
        expect(screen.queryByRole('button', { name: '답변 제출' })).not.toBeInTheDocument();
    });
});
describe('교사 확인과 본부 과제 연결', () => {
    it('기준을 기본 확정하지 않고 실제 인용과 의견을 입력해 확인한다', async () => {
        api.review.mockResolvedValue({ submission: { review: { comment: '확인 의견' } } }); render(<ShortResponseReviewQueue />);
        fireEvent.click(await screen.findByRole('button', { name: /예시 학생 · 초등 3학년/ }));
        expect(screen.getByRole('button', { name: '이 답변의 확인 의견 저장' })).toBeDisabled();
        for (const r of RESPONSE_RUBRIC) {
            expect(screen.getByLabelText(`${r.label} 확인`)).toHaveValue('');
            fireEvent.change(screen.getByLabelText(`${r.label} 확인`), { target: { value: 'CONFIRMED' } });
            fireEvent.change(screen.getByLabelText(`${r.label}의 답변 인용`), { target: { value: '조각을 안전하게 치운 행동' } });
        }
        fireEvent.change(screen.getByLabelText('학부모에게 전할 확인 의견'), { target: { value: '확인 의견' } });
        fireEvent.click(screen.getByRole('button', { name: '이 답변의 확인 의견 저장' }));
        await screen.findByText('이 답변의 확인 의견을 저장했습니다. 학부모 결과 화면에서 볼 수 있습니다.');
        expect(api.review.mock.calls[0][0].criteria).toHaveLength(4);
        expect(api.review.mock.calls[0][0]).not.toHaveProperty('teacherUid');
    });
    it('목록 실패를 대기 없음으로 표시하지 않는다', async () => {
        api.queue.mockRejectedValue(new Error('denied')); render(<ShortResponseReviewQueue />);
        await screen.findByRole('alert'); expect(screen.queryByText('검토 대기 답변이 없습니다.')).not.toBeInTheDocument();
    });
    it('서술형 설정은 명시적 검토 확인을 요구하고 질문 수정 뒤에는 확인을 취소한다', async () => {
        api.configuration.mockResolvedValue({ task: shortTask, sources: [shortSource] });
        api.configure.mockResolvedValue({ task: shortTask, sources: [shortSource] }); render(<ShortResponseSetup sessionId={shortTask.sessionId} />);
        fireEvent.click(screen.getByRole('button', { name: '현재 설정과 승인 지문 불러오기' }));
        const button = await screen.findByRole('button', { name: '검토한 과제 연결' });
        expect(button).toBeDisabled(); fireEvent.click(screen.getByRole('checkbox')); expect(button).not.toBeDisabled();
        fireEvent.change(screen.getByLabelText('학생에게 제시할 질문'), { target: { value: shortTask.prompt + ' 다시 생각해보세요.' } }); expect(button).toBeDisabled();
        fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(button);
        await waitFor(() => expect(api.configure).toHaveBeenCalledTimes(1));
        expect(api.configure.mock.calls[0][0]).toMatchObject({ expectedVersion: shortTask.version, sourceHash: shortSource.hash, reviewed: true });
    });
});

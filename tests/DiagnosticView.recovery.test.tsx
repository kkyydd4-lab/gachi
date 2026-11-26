import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { asset, form, allCorrect, user } from './trustFixtures';
import { scoreAssessment } from '../utils/assessment';
import type { ServerAssessment } from '../types/assessment';
const mocks = vi.hoisted(() => ({ start: vi.fn(), resume: vi.fn(), save: vi.fn(), submit: vi.fn() }));
vi.mock('../services/assessment', () => ({
    AssessmentService: mocks,
    AssessmentRequestError: class extends Error { constructor(public status: number, message: string) { super(message); } },
}));
vi.mock('../components/diagnostic/DiagnosticTest', () => ({ default: (props: any) => <div>
    <p>원본 제목: {props.passages[0]?.title}</p><p data-testid="deadline">{props.deadlineAt}</p>
    <p data-testid="answers">{JSON.stringify(props.answers)}</p>
    <button onClick={() => props.onAnswer(1, 1)}>답 1</button>
    <button onClick={props.onSubmit}>제출</button><button onClick={props.onTimeUp}>시간 종료</button>
</div> }));
vi.mock('../components/diagnostic/DiagnosticResults', () => ({ default: (props: any) => <div>
    <p>결과 화면</p><p data-testid="status">{props.saveStatus}</p>
    <p data-testid="result">{JSON.stringify(props.result)}</p><button onClick={props.onRetrySave}>다시 저장</button>
</div> }));
import DiagnosticView from '../components/DiagnosticView';
let server: ServerAssessment;
const key = `assessment_attempt_v2:${user.uid}`;
const props = () => ({ user, onSaveResult: vi.fn().mockResolvedValue(true), onExit: vi.fn(), onCancel: vi.fn() });
beforeEach(() => {
    vi.resetAllMocks(); sessionStorage.clear();
    server = { attemptId: 'server_attempt_00001', learningSessionId: form.sessionId, gradeGroup: asset.gradeGroup,
        formVersion: 'fixed-version', startedAt: Date.now(), deadlineAt: Date.now() + 60_000, serverNow: Date.now(),
        passages: [{ ...asset, questions: asset.questions.map(({ answer, rationale, errorCodes, ...q }) => q) }],
        answers: {}, revision: 0, status: 'ACTIVE' };
    mocks.start.mockImplementation(async () => structuredClone(server));
    mocks.resume.mockImplementation(async () => structuredClone(server));
    mocks.save.mockImplementation(async (_id, _revision, answers) => {
        server = { ...server, answers, revision: server.revision + 1, serverNow: Date.now() }; return structuredClone(server);
    });
    mocks.submit.mockImplementation(async () => {
        server = { ...server, status: 'COMPLETED', result: scoreAssessment([asset], server.answers, server.attemptId, form.sessionId) }; return structuredClone(server);
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('서버 평가 화면의 제출·복구', () => {
    it('프로필 갱신에 재출제하지 않고 답안 저장을 기다려 한 번 제출한다', async () => {
        const p = props(); const view = render(<DiagnosticView {...p} />);
        await screen.findByText('원본 제목: 짧은 글');
        fireEvent.click(screen.getByText('답 1'));
        view.rerender(<DiagnosticView {...p} user={{ ...user, name: '갱신된 이름' }} />);
        await act(async () => { fireEvent.click(screen.getByText('제출')); fireEvent.click(screen.getByText('시간 종료')); });
        await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('saved'));
        expect(mocks.start).toHaveBeenCalledOnce(); expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.submit).toHaveBeenCalledOnce();
        expect(p.onSaveResult.mock.calls[0][0].responseSummary.unanswered).toBe(11);
        expect(sessionStorage.getItem(key)).toBeNull();
    });
    it('새로고침 시 브라우저가 조작한 시험지·마감·점수 대신 서버 기록으로 복구한다', async () => {
        sessionStorage.setItem(key, JSON.stringify({ requestId: 'request_00000000001', attemptId: server.attemptId,
            deadlineAt: Date.now() + 999999, result: { totalScore: 100 }, passages: [{ title: '변조 제목' }] }));
        server.answers = { 1: 2 };
        render(<DiagnosticView {...props()} />);
        await screen.findByText('원본 제목: 짧은 글');
        expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.resume).toHaveBeenCalledWith(server.attemptId);
        expect(screen.getByTestId('answers')).toHaveTextContent('"1":2');
        expect(screen.queryByText('결과 화면')).not.toBeInTheDocument();
    });
    it('제출 응답을 잃으면 같은 응시를 복구하고 이미 확정된 서버 결과만 표시한다', async () => {
        const p = props(); mocks.submit.mockRejectedValueOnce(new Error('응답 유실'));
        const view = render(<DiagnosticView {...p} />);
        await screen.findByText('원본 제목: 짧은 글'); fireEvent.click(screen.getByText('제출'));
        await screen.findByText('응답 유실');
        const cache = JSON.parse(sessionStorage.getItem(key)!); expect(cache.submitting).toBe(true);
        server = { ...server, status: 'COMPLETED', result: scoreAssessment([asset], {}, server.attemptId, form.sessionId) };
        view.unmount(); render(<DiagnosticView {...p} />);
        await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('saved'));
        expect(mocks.submit).toHaveBeenCalledOnce(); expect(mocks.resume).toHaveBeenCalledWith(server.attemptId);
        expect(p.onSaveResult.mock.calls[0][0].totalScore).toBe(0);
    });
    it('서버가 시험지 준비 오류를 반환하면 임의 자료로 대체하지 않는다', async () => {
        mocks.start.mockRejectedValue(new Error('승인된 시험지 구성을 확인해주세요.'));
        render(<DiagnosticView {...props()} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('승인된 시험지');
        expect(screen.queryByText('제출')).not.toBeInTheDocument();
        expect(mocks.submit).not.toHaveBeenCalled();
    });
    it('답안 저장 실패를 표시하고 채점된 것처럼 결과를 만들지 않는다', async () => {
        mocks.save.mockRejectedValue(new Error('답안 저장 실패'));
        render(<DiagnosticView {...props()} />); await screen.findByText('원본 제목: 짧은 글');
        fireEvent.click(screen.getByText('답 1')); await screen.findByText('답안 저장 실패');
        fireEvent.click(screen.getByText('제출'));
        await waitFor(() => expect(screen.queryByText('서버에서 답안을 채점하고 있습니다.')).not.toBeInTheDocument());
        expect(mocks.submit).not.toHaveBeenCalled(); expect(screen.queryByText('결과 화면')).not.toBeInTheDocument();
    });
    it('다른 창의 새 답안이 있으면 오래된 브라우저 초안으로 덮어쓰지 않는다', async () => {
        sessionStorage.setItem(key, JSON.stringify({ requestId: 'request_00000000001', attemptId: server.attemptId, answers: allCorrect, revision: 0 }));
        server = { ...server, answers: { 1: 2 }, revision: 2 };
        render(<DiagnosticView {...props()} />); await screen.findByText('원본 제목: 짧은 글');
        expect(screen.getByTestId('answers')).toHaveTextContent('"1":2'); expect(mocks.save).not.toHaveBeenCalled();
    });
    it('부모 화면 갱신 실패는 재시도하면서 서버에 결과를 중복 저장하지 않는다', async () => {
        const p = props(); p.onSaveResult.mockResolvedValueOnce(false).mockResolvedValue(true);
        render(<DiagnosticView {...p} />); await screen.findByText('원본 제목: 짧은 글');
        fireEvent.click(screen.getByText('제출')); await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('failed'));
        fireEvent.click(screen.getByText('다시 저장')); await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('saved'));
        expect(mocks.submit).toHaveBeenCalledOnce();
    });
    it('시작 응답이 유실되어도 같은 요청 번호로 재시도한다', async () => {
        mocks.start.mockRejectedValueOnce(new Error('시작 응답 유실'));
        render(<DiagnosticView {...props()} />); await screen.findByText('시작 응답 유실');
        fireEvent.click(screen.getByText('다시 불러오기')); await screen.findByText('원본 제목: 짧은 글');
        expect(mocks.start.mock.calls[0][0]).toBe(mocks.start.mock.calls[1][0]);
    });
    it('시간 종료 시 서버가 받지 못한 답은 포함하지 않고 그 사실을 안내한다', async () => {
        mocks.save.mockRejectedValue(new Error('제한 시간이 끝났습니다.'));
        render(<DiagnosticView {...props()} />); await screen.findByText('원본 제목: 짧은 글');
        fireEvent.click(screen.getByText('답 1')); await screen.findByText('제한 시간이 끝났습니다.');
        fireEvent.click(screen.getByText('시간 종료'));
        await screen.findByText('결과 화면');
        expect(screen.getByTestId('result')).toHaveTextContent('"answered":0');
        expect(screen.getByText(/서버에 저장된 답안으로 채점했습니다/)).toBeInTheDocument();
    });
    it('화면을 나간 뒤 도착한 제출 응답으로 다른 화면의 프로필을 바꾸지 않는다', async () => {
        const p = props(); let resolve!: (value: ServerAssessment) => void;
        mocks.submit.mockReturnValue(new Promise(r => { resolve = r; }));
        const view = render(<DiagnosticView {...p} />); await screen.findByText('원본 제목: 짧은 글');
        fireEvent.click(screen.getByText('제출')); await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
        view.unmount();
        await act(async () => resolve({ ...server, status: 'COMPLETED', result: scoreAssessment([asset], {}, server.attemptId, form.sessionId) }));
        expect(p.onSaveResult).not.toHaveBeenCalled();
    });
    it('이전 시험의 답안·계산 결과를 보존하되 새 평가에는 복사하지 않는다', async () => {
        const legacy = { userId: user.uid, delivery: { passages: [asset] }, pendingResult: { totalScore: 100 }, questionLogs: allCorrect };
        sessionStorage.setItem('current_session', JSON.stringify(legacy));
        render(<DiagnosticView {...props()} />); await screen.findByText('원본 제목: 짧은 글');
        expect(screen.getByText(/그 답안은 이번 새 평가에 옮기지 않습니다/)).toBeInTheDocument();
        expect(screen.getByTestId('answers')).toHaveTextContent('{}');
        expect(JSON.parse(sessionStorage.getItem('current_session')!)).toEqual(legacy);
    });
});

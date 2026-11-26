import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import DiagnosticTest from '../components/diagnostic/DiagnosticTest';
import { passages } from './trustFixtures';
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-09T00:00:00Z'));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const props = { passages, currentPassageIdx: 0, answers: {}, onAnswer: vi.fn(), onNextPassage: vi.fn(), onPrevPassage: vi.fn(), onSubmit: vi.fn() };
describe('새로고침·백그라운드에서도 유지되는 제한시간', () => {
    it('답 선택에 따른 재렌더와 재마운트가 종료 시각을 늦추지 않는다', () => {
        const deadlineAt = Date.now() + 60_000;
        const onTimeUp = vi.fn();
        const first = render(<DiagnosticTest {...props} deadlineAt={deadlineAt} onTimeUp={onTimeUp} />);
        expect(screen.getByText('1:00')).toBeInTheDocument();
        act(() => vi.advanceTimersByTime(20_000));
        first.rerender(<DiagnosticTest {...props} answers={{ 1: 1 }} deadlineAt={deadlineAt} onTimeUp={onTimeUp} />);
        expect(screen.getByText('0:40')).toBeInTheDocument();
        first.unmount();
        act(() => vi.advanceTimersByTime(10_000));
        render(<DiagnosticTest {...props} deadlineAt={deadlineAt} onTimeUp={onTimeUp} />);
        expect(screen.getByText('0:30')).toBeInTheDocument();
        act(() => vi.advanceTimersByTime(31_000));
        expect(onTimeUp).toHaveBeenCalledOnce();
    });
    it('기한 지난 시험을 다시 열거나 브라우저 타이머가 지연돼도 한 번 제출한다', () => {
        const deadlineAt = Date.now() + 60_000;
        const onTimeUp = vi.fn();
        const view = render(<DiagnosticTest {...props} deadlineAt={deadlineAt} onTimeUp={onTimeUp} />);
        act(() => { vi.setSystemTime(new Date(Date.now() + 180_000)); vi.advanceTimersByTime(1_000); });
        expect(onTimeUp).toHaveBeenCalledOnce();
        view.rerender(<DiagnosticTest {...props} deadlineAt={deadlineAt} onTimeUp={onTimeUp} />);
        act(() => vi.advanceTimersByTime(5_000));
        expect(onTimeUp).toHaveBeenCalledOnce();
        view.unmount();
        const resumedTimeUp = vi.fn();
        render(<DiagnosticTest {...props} deadlineAt={deadlineAt} onTimeUp={resumedTimeUp} />);
        expect(resumedTimeUp).toHaveBeenCalledOnce();
    });
});

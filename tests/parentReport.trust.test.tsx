import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ParentReportSummary from '../components/report/ParentReportSummary';
import { summarizeParentReport } from '../utils/parentReport';
import { scoreAssessment } from '../utils/assessment';
import { passages, allCorrect } from './trustFixtures';

const result = (answers = allCorrect) => ({ ...scoreAssessment(passages, answers, 'attempt', 'form'), verification: 'SERVER' as const });
afterEach(cleanup);

describe('학부모 요약의 실제 응답 근거', () => {
    it('정답·오답·미응답을 구분하고 실제 선택과 출제 지문을 보존한다', () => {
        const scored = result({ 1: 1, 2: 2, 3: 99 });
        const summary = summarizeParentReport(scored);
        expect([summary.correct, summary.incorrect, summary.unanswered]).toEqual([1, 1, 10]);
        expect(summary.responses.slice(0, 3).map(r => [r.outcome, r.selectedAnswer])).toEqual([
            ['CORRECT', 1], ['INCORRECT', 2], ['UNANSWERED', null],
        ]);
        expect(summary.sources[0].content).toBe(passages[0].content);
        render(<ParentReportSummary result={scored} />);
        expect(screen.getAllByText('아이의 선택: 미응답')).toHaveLength(2);
        expect(screen.getByText('아이의 선택: 2번 · 다른 답')).toBeInTheDocument();
        expect(screen.getAllByText(passages[0].content)).toHaveLength(4);
    });
    it('전부 정답이면 임의 약점과 수업 처방을 만들지 않는다', () => {
        const summary = summarizeParentReport(result());
        expect(summary.evidenceAvailable).toBe(true);
        expect(summary.incorrect).toBe(0);
        expect(summary.nextStep).toContain('정답을 고른 이유까지');
        expect(summary.nextStep).not.toMatch(/약점|부족|수업|구매/);
        render(<ParentReportSummary result={result()} />);
        expect(screen.queryByText('다시 살펴볼 문항 예시')).not.toBeInTheDocument();
        expect(screen.getByText('정답을 고른 문항 예시')).toBeInTheDocument();
    });
    it('전부 미응답이면 능력 부족 대신 풀이 상황부터 확인한다', () => {
        const summary = summarizeParentReport(result({}));
        expect(summary.incorrect).toBe(0);
        expect(summary.unanswered).toBe(12);
        expect(summary.nextStep).toContain('시간, 글의 이해, 화면 사용');
        expect(summary.nextStep).not.toMatch(/낮은|부족|약점/);
    });
    it('보호된 결과와 연결되지 않은 응답 기록은 실제 문항 근거로 표시하지 않는다', () => {
        const unverified = { ...result(), verification: 'LEGACY' as const };
        expect(summarizeParentReport(unverified).responses).toEqual([]);
        render(<ParentReportSummary result={unverified} />);
        expect(screen.queryByText('실제 문항과 아이의 선택')).not.toBeInTheDocument();
        expect(screen.getByText(/현재 시험지로 추정해/)).toBeInTheDocument();
    });
    it('새 필드가 없는 과거 기록의 미응답·정답 상세를 역추정하지 않는다', () => {
        const old = result();
        delete old.responseSummary;
        delete old.responseEvidence;
        const summary = summarizeParentReport(old);
        expect(summary.correct).toBe(12);
        expect(summary.incorrect).toBeNull();
        expect(summary.unanswered).toBeNull();
        expect(summary.evidenceAvailable).toBe(false);
    });
    it('집계·정답 여부·선택지·지문 연결이 불일치하면 문항 근거를 숨긴다', () => {
        for (const corrupt of [
            (r: ReturnType<typeof result>) => { r.responseEvidence!.responses[0].outcome = 'INCORRECT'; },
            (r: ReturnType<typeof result>) => { r.responseEvidence!.responses[0].selectedAnswer = 99; },
            (r: ReturnType<typeof result>) => { r.responseEvidence!.responses[0].sourceIndex = 99; },
            (r: ReturnType<typeof result>) => { r.responseEvidence!.responses[0].questionId = 2; },
            (r: ReturnType<typeof result>) => { r.responseSummary!.correct = 11; },
        ]) {
            const scored = result(); corrupt(scored);
            expect(summarizeParentReport(scored).responses).toEqual([]);
        }
    });
    it('불가능한 응답 집계는 요약에 사용하지 않는다', () => {
        const scored = result();
        scored.responseSummary!.answered = 13;
        const summary = summarizeParentReport(scored);
        expect(summary.total).toBeNull();
        expect(summary.correct).toBeNull();
        expect(summary.nextStep).toContain('기록을 먼저');
    });
    it('메모만으로 교사가 평가를 확인했다고 표시하지 않는다', () => {
        const view = render(<ParentReportSummary result={{ ...result(), teacherNote: '학생과 지문을 다시 읽었습니다.' }} />);
        expect(screen.getByText('교사 기록')).toBeInTheDocument();
        expect(view.container.textContent).not.toContain('교사 확인 완료');
    });
});

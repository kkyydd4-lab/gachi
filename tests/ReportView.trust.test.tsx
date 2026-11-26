import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { scoreAssessment } from '../utils/assessment';
import { passages, allCorrect, user } from './trustFixtures';
vi.mock('../components/ConsultationPanel', () => ({ default: () => <div>선택적 상담</div> }));
vi.mock('../components/report/ShortResponsePanel', () => ({ default: () => <div>선택적 서술형</div> }));
vi.mock('../services/api', () => ({
    ConsultationService: { requestConsultation: vi.fn() }, AuthService: { updateTestResultNote: vi.fn() },
    WritingService: { getByStudent: vi.fn().mockResolvedValue([]) }, ReadingLogService: { getByStudent: vi.fn().mockResolvedValue([]) },
}));
import ReportView from '../components/ReportView';
afterEach(cleanup);
describe('과거 결과도 과장 없이 보여주는 학부모 리포트', () => {
    it('임의 평균·레벨·잠재 점수·미평가 약점·미확인 도서 처방을 보여주지 않는다', async () => {
        const result = { ...scoreAssessment(passages, allCorrect, 'attempt', 'form'), level: '가치 Grand Master', percentile: 3, overallBand: 4 as const,
            competencies: scoreAssessment(passages, allCorrect, 'attempt', 'form').competencies.map(c => ({ ...c, average: 72 })),
            prescription: { id: 'legacy', targetCompetency: '추론적 이해', recommendedBooks: [{ title: '검증 안 된 추천', author: '', reason: '' }], mission: { title: '예측', description: '' } },
        };
        let view: ReturnType<typeof render>;
        await act(async () => { view = render(<ReportView user={{ ...user, testResult: result, testHistory: [result, result] }} currentView="REPORT" setView={vi.fn()} onLogout={vi.fn()} onStartTest={vi.fn()} />); });
        expect(screen.getByText('이번 평가에서 확인한 내용')).toBeInTheDocument();
        expect(screen.getByText('추론적 이해 - 미평가')).toBeInTheDocument();
        expect(screen.getByText('비판적 이해 - 미평가')).toBeInTheDocument();
        expect(view.container.textContent).not.toMatch(/Grand Master|AVG|잠재력 예측|기초탄탄|추론약점|검증 안 된 추천|성장 추이 그래프|글쓰기에서 좋아진 점|종합 4수준/);
        expect(screen.getByText('평가 기록')).toBeInTheDocument();
        expect(screen.queryByText(/교사가 확인한 글쓰기 피드백이 아직 없습니다/)).not.toBeInTheDocument();
        expect(screen.queryByText('이번 달 읽은 책')).not.toBeInTheDocument();
        expect(screen.queryByText('이번 달 쓴 글')).not.toBeInTheDocument();
        expect(screen.queryByText('진로 탐색')).not.toBeInTheDocument();
        expect(screen.queryByText('준비중')).not.toBeInTheDocument();
        expect(screen.getByText('전체 영역 결과와 문항 해설').closest('details')).not.toHaveAttribute('open');
        expect(screen.getByText('선택적 상담').closest('details')).toBeNull();
    });
    it('기존 학습 기록 화면에서는 월간 기록을 계속 열람할 수 있다', async () => {
        await act(async () => { render(<ReportView user={{ ...user, testResult: scoreAssessment(passages, allCorrect, 'attempt', 'form') }} showLearningRecords currentView="REPORT" setView={vi.fn()} onLogout={vi.fn()} onStartTest={vi.fn()} />); });
        expect(screen.getByText('이번 달 읽은 책')).toBeInTheDocument();
        expect(screen.getByText('이번 달 쓴 글')).toBeInTheDocument();
        expect(screen.getByText(/교사가 확인한 글쓰기 피드백이 아직 없습니다/)).toBeInTheDocument();
        expect(screen.getByText('전체 영역 결과와 문항 해설').closest('details')).toHaveAttribute('open');
    });
});

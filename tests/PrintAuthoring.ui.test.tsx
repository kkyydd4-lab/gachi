import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { authoredState, withShort } from './assessmentAuthoringFixtures';
const api = vi.hoisted(() => ({ getSessionById: vi.fn(), getAssetById: vi.fn() }));
vi.mock('../services/api', () => ({ LearningSessionService: { getSessionById: api.getSessionById }, AssetService: { getAssetById: api.getAssetById } }));
import PrintView from '../components/print/PrintView';
beforeEach(() => {
    vi.clearAllMocks(); const s = authoredState(withShort());
    api.getSessionById.mockResolvedValue({ ...s.session, authoredPackage: s.package });
    api.getAssetById.mockResolvedValue({ ...s.package.passages[0], assetId: s.session.assetIds[0], gradeGroup: s.package.gradeGroup,
        questions: s.package.passages[0].questions.map((q, i) => ({ ...q, id: i + 1 })) });
});
afterEach(cleanup);
const open = () => render(<MemoryRouter><PrintView sessionIdProp="gpt_example" /></MemoryRouter>);
describe('동일한 제작 원본의 인쇄 출력', () => {
    it('지문·문항·선택 서술형을 표시하고 검토 초안임을 구분한다', async () => {
        open(); await screen.findByText(withShort().passages[0].content);
        expect(screen.getByText(withShort().passages[0].questions[0].question)).toBeInTheDocument();
        expect(screen.getByText(withShort().shortResponse!.prompt)).toBeInTheDocument();
        expect(screen.getByText('검토용 초안 · 출제 승인 전')).toBeInTheDocument();
        expect(screen.queryByText(withShort().shortResponse!.fullExample)).not.toBeInTheDocument();
    });
    it('학생 답안에는 예시 답을 넣지 않으며 교사용 해설에만 기준·예시를 표시한다', async () => {
        const view = open(); await screen.findByText(withShort().shortResponse!.prompt);
        fireEvent.click(screen.getByRole('button', { name: '답안지' }));
        expect(await screen.findByText(/도움 여부: □ 도움 없음/)).toBeInTheDocument();
        expect(screen.queryByText(withShort().shortResponse!.fullExample)).not.toBeInTheDocument();
        expect(view.container.querySelectorAll('.sheet .pr-omr-row')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: '정답·해설' }));
        expect(await screen.findByText(withShort().shortResponse!.fullExample)).toBeInTheDocument();
        expect(screen.getByText(withShort().shortResponse!.partialExample)).toBeInTheDocument();
    });
    it('원본 지문이 누락되면 축소 문제지를 만들지 않는다', async () => {
        api.getAssetById.mockResolvedValue(null); const view = open(); await screen.findByText(/원본에 연결된 지문이 누락/);
        expect(view.container.querySelector('.sheet')).toBeNull();
    });
});

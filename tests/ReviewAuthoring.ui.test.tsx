import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { authoredState } from './assessmentAuthoringFixtures';
vi.mock('../components/admin/AssessmentAuthoringPanel', () => ({ default: ({ sessionId }: any) => <div>원본 선택: {sessionId || '신규'}</div> }));
vi.mock('../components/admin/ShortResponseSetup', () => ({ default: () => <div>기존 서술형 별도 설정</div> }));
import ReviewTab from '../components/admin/ReviewTab';
afterEach(cleanup);
const open = (archived = false) => {
    const s = authoredState(undefined, archived ? 'ARCHIVED' : 'DRAFT');
    const asset = { ...s.package.passages[0], assetId: s.session.assetIds[0], gradeGroup: s.package.gradeGroup,
        questions: s.package.passages[0].questions.map((q, i) => ({ ...q, id: i + 1 })), createdAt: s.session.createdAt,
        authoringVersion: s.package.schemaVersion, status: 'APPROVED' as const };
    const mutations = { updateAssetStatus: vi.fn(), deleteAsset: vi.fn(), bulkDeleteRejected: vi.fn(), updateLearningSessionStatus: vi.fn(), deleteLearningSession: vi.fn() };
    render(<ReviewTab config={{} as any} filteredAssets={archived ? [] : [asset]} allAssets={[asset]} learningSessions={[s.session]}
        filterStatus={archived ? 'REJECTED' : 'CANDIDATE'} setFilterStatus={vi.fn()} {...mutations} />);
    return mutations;
};
describe('새 원본과 기존 검토 화면의 연결', () => {
    it('새 원본은 기존 일괄 승인·별도 서술형 설정 대신 원본 검토로 이동한다', () => {
        const mutations = open(); expect(screen.queryByRole('button', { name: /승인하기/ })).not.toBeInTheDocument();
        expect(screen.queryByText('기존 서술형 별도 설정')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '원본 편집·검토' })); expect(screen.getByText('원본 선택: gpt_example')).toBeInTheDocument();
        Object.values(mutations).forEach(method => expect(method).not.toHaveBeenCalled());
    });
    it('교체된 옛 원본은 상태 필터와 관계없이 실제 연결 지문을 표시하고 영구 삭제를 제공하지 않는다', () => {
        open(true); expect(screen.getByText('함께 정리한 책')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /기존 방식 반려 문항 삭제/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /영구 삭제/ })).not.toBeInTheDocument();
    });
});

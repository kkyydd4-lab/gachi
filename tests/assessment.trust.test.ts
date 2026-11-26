import { describe, expect, it } from 'vitest';
import { scoreAssessment, describeAssessment, mergeAssessmentResult } from '../utils/assessment';
import { attachErrorCodes, overallBandOf } from '../utils/scoring';
import { passages, allCorrect } from './trustFixtures';

describe('근거에 한정한 읽기 평가', () => {
    it('저학년 12문항 전부 정답이면 미출제 추론·비판 영역을 약점으로 진단하지 않는다', () => {
        const result = scoreAssessment(passages, allCorrect, 'attempt-1', 'form');
        const summary = describeAssessment(result);
        expect(result.responseSummary).toEqual({ total: 12, correct: 12, answered: 12, unanswered: 0 });
        expect(summary.unassessed).toEqual(['추론적 이해', '비판적 이해']);
        expect(summary.overallAssessment).toContain('12문항 중 12문항');
        expect(summary.overallAssessment).not.toMatch(/약점|부족|빠르게|성장형|마스터/);
        expect(result).not.toHaveProperty('percentile');
        expect(result).not.toHaveProperty('level');
        expect(result).not.toHaveProperty('prescription');
        expect(result).not.toHaveProperty('overallBand');
        expect(result.competencies.every(c => !('average' in c))).toBe(true);
        expect(result.domains!.every(d => d.band === null)).toBe(true);
    });
    it('미응답과 범위 밖 선택지를 응답으로 집계하지 않는다', () => {
        const result = scoreAssessment(passages, { 1: 1, 2: 2, 3: 99, 4: 0, 999: 1 }, 'attempt-2', 'form');
        expect(result.responseSummary).toEqual({ total: 12, correct: 1, answered: 2, unanswered: 10 });
        expect(result.totalScore).toBe(8);
        expect(result.wrongAnswers!.find(w => w.questionId === 3)?.userAnswer).toBe(0);
        expect(result.wrongAnswers!.every(w => !('errorCode' in w))).toBe(true);
        expect(describeAssessment(result).overallAssessment).toContain('미응답 10문항');
    });
    it('실제로 선택한 오답에만 확인 코드를 붙인다', () => {
        const q = { ...passages[0].questions[0], errorCodes: [null, 'E-01' as const] };
        const result = scoreAssessment([{ ...passages[0], questions: [q] }], { [q.id]: 2 }, 'attempt-3', 'form');
        expect(result.errorPattern).toEqual([{ code: 'E-01', count: 1, isMain: false }]);
        expect(result.wrongAnswers![0].errorCode).toBe('E-01');
        const unattempted = scoreAssessment([{ ...passages[0], questions: [q] }], {}, 'attempt-4', 'form');
        expect(unattempted.errorPattern).toEqual([]);
        expect(unattempted.wrongAnswers![0]).not.toHaveProperty('errorCode');
    });
    it('빈 시험은 채점하지 않고 소수 문항에는 종합 밴드를 만들지 않는다', () => {
        expect(() => scoreAssessment([], {}, 'empty', 'form')).toThrow();
        expect(overallBandOf(0, 0)).toBeNull();
        expect(overallBandOf(2, 2)).toBeNull();
    });
    it('오답 코드가 없는 기록에 undefined 필드를 추가하지 않는다', () => {
        const result = scoreAssessment(passages, {}, 'attempt-5', 'form');
        expect(attachErrorCodes(result.wrongAnswers!, passages[0].questions, {})).toEqual(result.wrongAnswers);
        expect(result.wrongAnswers![0]).not.toHaveProperty('errorCode');
    });
});

describe('결과 저장 재시도', () => {
    it('중복 시도 이력을 추가하지 않고 최신 교사 메모를 보존한다', () => {
        const result = scoreAssessment(passages, allCorrect, 'same-attempt', 'form');
        const saved = { ...result, teacherNote: '직접 확인한 메모' };
        const merged = mergeAssessmentResult({ testResult: saved, testHistory: [result] }, result);
        expect(merged.testHistory).toHaveLength(1);
        expect(merged.testResult.teacherNote).toBe('직접 확인한 메모');
    });
    it('이전 시도의 늦은 저장이 더 최근 결과를 덮지 않는다', () => {
        const old = { ...scoreAssessment(passages, {}, 'old', 'form'), generatedAt: '2026-10-08T00:00:00Z' };
        const recent = { ...old, attemptId: 'recent', generatedAt: '2026-10-09T00:00:00Z' };
        const merged = mergeAssessmentResult({ testResult: recent, testHistory: [recent] }, old);
        expect(merged.testResult.attemptId).toBe('recent');
        expect(merged.testHistory).toHaveLength(2);
    });
});

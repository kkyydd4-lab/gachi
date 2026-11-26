import React from 'react';
import type { TestResult } from '../../types';
import { summarizeParentReport } from '../../utils/parentReport';
import { describeAssessment } from '../../utils/assessment';

export default function ParentReportSummary({ result, history = [] }: { result: TestResult; history?: TestResult[] }) {
    const report = summarizeParentReport(result);
    const groups = [
        { outcome: 'CORRECT', label: '정답을 고른 문항', count: report.correct },
        { outcome: 'INCORRECT', label: '다시 살펴볼 문항', count: report.incorrect },
        { outcome: 'UNANSWERED', label: '답하지 않은 문항', count: report.unanswered },
    ] as const;
    return <section aria-label="학부모 결과 요약" className="bg-white rounded-[2rem] p-6 md:p-10 border border-gray-100 shadow-sm space-y-6">
        <h3 className="text-2xl font-black text-navy">이번 평가에서 확인한 내용</h3>
        <p className="text-sm text-gray-500" role="status">{result.verification === 'SERVER'
            ? '제출 당시의 시험지와 저장된 답안으로 채점했습니다. 교사의 풀이 과정 확인과는 구분됩니다.'
            : '이전 방식으로 저장된 참고 기록입니다. 서버에서 답안과 채점을 검증한 결과는 아닙니다.'}</p>
        <p className="text-sm text-gray-500">
            {Number.isFinite(Date.parse(result.generatedAt)) && `평가 날짜: ${new Date(result.generatedAt).toLocaleDateString('ko-KR')}`}
            {result.verification === 'SERVER' && result.gradeAtStart && ` · 응시 당시 학년: ${result.gradeAtStart}`}
        </p>
        <p className="text-navy font-bold leading-relaxed">{report.total !== null && report.correct !== null
            ? `이번에 출제된 ${report.total}문항 중 ${report.correct}문항에 정답을 골랐습니다.`
            : '응답 수를 확인하지 못해 결과 요약을 제공할 수 없습니다.'}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {groups.map(group => <div key={group.outcome} className="bg-navy/5 rounded-2xl p-5">
                <p className="text-sm font-bold text-navy">{group.label}</p>
                <p className="mt-2 text-2xl font-black text-navy">{group.count === null ? '기록 없음' : `${group.count}문항`}</p>
                {group.outcome === 'UNANSWERED' && <p className="text-xs text-gray-500 mt-2">답을 고르지 않은 문항입니다.</p>}
            </div>)}
        </div>
        <div className="space-y-2 text-sm text-gray-600 leading-relaxed">
            <p>이번 결과는 선택형 응답에 대한 기록입니다. 지문 근거를 설명하는 능력, 서술형 답변, 읽기 습관은 별도로 확인해야 합니다.</p>
            {report.unassessed.length > 0 && <p>이번에 출제하지 않은 영역: {report.unassessed.join(' · ')}.</p>}
            <p>문항 수와 난도에 따라 결과가 달라질 수 있습니다. 이 결과만으로 학년 수준이나 문해력 전체를 판정하지 않습니다.</p>
        </div>
        {report.evidenceAvailable ? <div className="space-y-4">
            <h4 className="font-black text-navy">실제 문항과 아이의 선택</h4>
            <p className="text-sm text-gray-500">각 구분에서 최대 2문항을 보여줍니다. 관련 지문은 출제 당시의 글이며, 아이가 직접 고른 근거는 아닙니다.</p>
            {groups.map(group => {
                const examples = report.responses.filter(r => r.outcome === group.outcome).slice(0, 2);
                return examples.length > 0 && <div key={group.outcome} className="space-y-2">
                    <p className="text-sm font-bold text-navy">{group.label} 예시</p>
                    {examples.map(response => <details key={response.questionId} className="rounded-2xl border border-gray-200 p-4">
                        <summary className="cursor-pointer font-bold text-navy break-words">문항 {response.questionId} · {response.category} · {report.sources[response.sourceIndex].title}</summary>
                        <div className="mt-4 space-y-3 text-sm leading-relaxed text-navy">
                            <p className="font-bold whitespace-pre-wrap">{response.question}</p>
                            {response.context?.content && <p className="whitespace-pre-wrap bg-gray-50 p-3 rounded-xl">보기: {response.context.content}</p>}
                            <ol className="list-decimal pl-5 space-y-1">{response.options.map((option, i) => <li key={i}>{option}</li>)}</ol>
                            <p className="font-bold">아이의 선택: {response.selectedAnswer === null ? '미응답' : `${response.selectedAnswer}번 · ${response.options[response.selectedAnswer - 1]}`}</p>
                            <p>정답: {response.correctAnswer}번 · {response.options[response.correctAnswer - 1]}</p>
                            <details className="bg-gray-50 p-3 rounded-xl">
                                <summary className="cursor-pointer">관련 지문 보기</summary>
                                <p className="mt-3 whitespace-pre-wrap">{report.sources[response.sourceIndex].content}</p>
                            </details>
                        </div>
                    </details>)}
                </div>;
            })}
        </div> : <p className="text-sm text-gray-500">이 기록에서는 제출 당시의 전체 문항과 선택을 함께 확인할 수 없습니다. 과거 정답 문항을 현재 시험지로 추정해 보여주지 않습니다.</p>}
        <div className="bg-primary/5 p-5 rounded-2xl space-y-2">
            <h4 className="font-black text-navy">집에서 함께 확인할 한 가지</h4>
            <p className="text-sm text-navy leading-relaxed">{report.nextStep}</p>
        </div>
        {result.teacherNote?.trim() && <div className="border-t pt-4 space-y-2">
            <h4 className="font-black text-navy">교사 기록</h4>
            <p className="text-sm whitespace-pre-wrap text-navy">{result.teacherNote}</p>
            <p className="text-xs text-gray-500">기록된 의견입니다. 이 메모만으로 전체 평가의 검토 완료 여부를 표시하지 않습니다.</p>
        </div>}
        {history.length >= 2 && <details className="border-t pt-4">
            <summary className="cursor-pointer font-black text-navy">평가 기록</summary>
            <p className="text-sm text-gray-500 my-3">회차마다 문항과 난도가 다를 수 있어 정답 수의 차이를 실력 향상으로 해석하지 않습니다.</p>
            <ul className="space-y-2 text-sm text-navy">{history.map((record, i) => {
                const summary = describeAssessment(record);
                return <li key={`${record.attemptId || record.generatedAt}-${i}`}>{i + 1}회 · {new Date(record.generatedAt).toLocaleDateString('ko-KR')} · {summary.correct}/{summary.total}문항 정답</li>;
            })}</ul>
        </details>}
        <a href="#consultation" className="inline-block text-secondary font-bold underline">궁금한 점이 있으면 상담을 신청할 수 있어요</a>
        <p className="text-sm text-gray-500">상담을 신청하지 않아도 결과와 문항 해설을 볼 수 있습니다.</p>
    </section>;
}

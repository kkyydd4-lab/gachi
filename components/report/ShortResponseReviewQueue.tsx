import React, { useEffect, useState } from 'react';
import { ShortResponseService, ShortResponseRequestError } from '../../services/shortResponses';
import { RESPONSE_HELP, RESPONSE_JUDGMENTS, RESPONSE_RUBRIC } from '../../data/shortResponseRubric';
import type { ResponseCriterionReview, ResponseJudgment, ShortResponseSubmission } from '../../types/shortResponse';

export default function ShortResponseReviewQueue() {
    const [rows, setRows] = useState<ShortResponseSubmission[]>([]);
    const [selected, setSelected] = useState<ShortResponseSubmission | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [criteria, setCriteria] = useState<Record<string, { judgment: ResponseJudgment | ''; studentEvidence: string }>>({});
    const [comment, setComment] = useState('');
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        let active = true;
        setLoading(true); setRows([]); setSelected(null); setError('');
        ShortResponseService.queue().then(value => { if (active) setRows(value); })
            .catch(() => { if (active) setError('검토 대기 답변을 불러오지 못했습니다. 권한과 연결을 확인해주세요.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [refresh]);
    const choose = (row: ShortResponseSubmission) => {
        setSelected(row); setCriteria(Object.fromEntries(RESPONSE_RUBRIC.map(r => [r.criterion, { judgment: '', studentEvidence: '' }])));
        setComment(''); setError(''); setMessage('');
    };
    const canConfirm = selected && comment.trim() && RESPONSE_RUBRIC.every(r => criteria[r.criterion]?.judgment
        && (criteria[r.criterion].judgment === 'UNOBSERVED' || criteria[r.criterion].studentEvidence.trim()));
    const confirm = async () => {
        if (!selected || saving || !canConfirm) return;
        setSaving(true); setError('');
        try {
            const result = await ShortResponseService.review({ attemptId: selected.attemptId, expectedRevision: selected.revision,
                criteria: RESPONSE_RUBRIC.map(r => ({ criterion: r.criterion, ...criteria[r.criterion] })) as ResponseCriterionReview[], comment: comment.trim() });
            if (!result.submission?.review) throw new Error('confirmation missing');
            setRows(previous => previous.filter(r => r.attemptId !== selected.attemptId));
            setSelected(null); setMessage('이 답변의 확인 의견을 저장했습니다. 학부모 결과 화면에서 볼 수 있습니다.');
        } catch (e) { setError(e instanceof ShortResponseRequestError ? e.message : '확인 의견의 저장을 확인하지 못했습니다. 재시도하거나 대기 목록을 다시 불러와주세요.'); }
        finally { setSaving(false); }
    };
    return <section className="bg-white p-6 md:p-8 rounded-3xl border border-gray-100 space-y-5">
        <div className="flex flex-wrap justify-between gap-3"><h2 className="text-2xl font-black text-navy">짧은 서술형 확인</h2><button type="button" disabled={saving || loading} className="underline" onClick={() => setRefresh(v => v + 1)}>목록 새로고침</button></div>
        <p className="text-sm text-gray-600">이번 답변의 근거를 확인합니다. 객관식 점수에 합산하거나 전체 능력 등급을 부여하지 않습니다. 본부는 미배정 답변도 확인하고 승인 교사는 현재 자기 지점 학생의 답변을 확인합니다.</p>
        {loading && <p role="status">검토 대기 답변을 불러오고 있습니다.</p>}
        {error && <p role="alert" className="text-red-600">{error}</p>}{message && <p role="status" className="text-primary font-bold">{message}</p>}
        {!loading && !error && rows.length === 0 && <p>검토 대기 답변이 없습니다.</p>}
        {rows.map(row => <button type="button" key={row.attemptId} disabled={saving} onClick={() => choose(row)} className="block text-left w-full rounded-xl border border-gray-200 p-4 hover:border-primary">
            <span className="font-bold">{row.studentName} · {row.grade}</span><span className="block text-sm text-gray-500">{row.task.source.title} · {new Date(row.submittedAt).toLocaleDateString('ko-KR')}{!row.academyId && ' · 지점 미배정'}</span>
        </button>)}
        <p className="text-xs text-gray-500">최대 100개의 대기 답변을 불러옵니다. 확인을 저장하고 새로고침하면 다음 답변을 확인할 수 있습니다.</p>
        {selected && <form onSubmit={e => { e.preventDefault(); void confirm(); }} className="space-y-5 border-t pt-5">
            <h3 className="text-xl font-bold">{selected.studentName} 학생의 설명</h3><p className="font-bold">{selected.task.prompt}</p>
            <details className="bg-gray-50 p-4 rounded-xl"><summary className="cursor-pointer">출제 당시 지문: {selected.task.source.title}</summary><p className="whitespace-pre-wrap mt-3">{selected.task.source.content}</p></details>
            <p className="whitespace-pre-wrap border border-primary/30 rounded-xl p-4">{selected.text}</p>
            <p className="text-sm text-gray-600">도움 여부(응답자 기록): {RESPONSE_HELP[selected.help]}. 객관식 결과와 정답 해설을 볼 수 있는 단계에서 작성한 추가 활동입니다.</p>
            <details className="bg-gray-50 p-4 rounded-xl"><summary className="cursor-pointer">과제별 검토 기준과 예시</summary><div className="mt-3 space-y-3 text-sm">
                <p>확인할 내용: {selected.task.expectedUnderstanding}</p><p>지문 근거 예: {selected.task.evidenceExamples.join(' / ')}</p>
                <p className="whitespace-pre-wrap">확인 예시: {selected.task.fullExample}</p><p className="whitespace-pre-wrap">부분 확인 예시: {selected.task.partialExample}</p>
                <p>뜻을 유지한 바꾸어 말하기와 타당한 다른 근거도 인정합니다.</p>
            </div></details>
            <p className="text-sm text-gray-600">각 기준을 직접 선택해주세요. 확인·부분 확인에는 학생 답변에서 그대로 인용한 부분이 필요합니다. 입력 도움·맞춤법·분량과 내용 이해를 구분해주세요.</p>
            {RESPONSE_RUBRIC.map(r => <fieldset key={r.criterion} disabled={saving} className="border border-gray-200 p-4 rounded-xl space-y-3">
                <legend className="font-bold px-2">{r.label}</legend>
                <label className="block text-sm">{r.label} 확인<select aria-label={`${r.label} 확인`} className="block border border-gray-300 rounded-lg p-2 w-full mt-1" value={criteria[r.criterion]?.judgment || ''}
                    onChange={e => setCriteria(previous => ({ ...previous, [r.criterion]: { ...previous[r.criterion], judgment: e.target.value as ResponseJudgment } }))}>
                    <option value="">직접 선택해주세요</option>{Object.entries(RESPONSE_JUDGMENTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select></label>
                <ul className="space-y-1 text-xs text-gray-500">{Object.entries(r.descriptions).map(([value, description]) => <li key={value}>{RESPONSE_JUDGMENTS[value as ResponseJudgment]}: {description}</li>)}</ul>
                <label className="block text-sm">{r.label}의 답변 인용<textarea aria-label={`${r.label}의 답변 인용`} rows={2} maxLength={1500} className="block w-full border border-gray-300 rounded-lg p-2 mt-1" value={criteria[r.criterion]?.studentEvidence || ''}
                    onChange={e => setCriteria(previous => ({ ...previous, [r.criterion]: { ...previous[r.criterion], studentEvidence: e.target.value } }))} /></label>
            </fieldset>)}
            <label className="block font-bold">학부모에게 전할 확인 의견<textarea aria-label="학부모에게 전할 확인 의견" value={comment} maxLength={1500} rows={4} disabled={saving} onChange={e => setComment(e.target.value)} className="block w-full border border-gray-300 rounded-xl p-3 mt-2 font-normal" /></label>
            <p className="text-xs text-gray-500">이번 답변에서 해낸 것과 더 물어볼 내용을 구체적으로 적어주세요. 저장한 확인 의견은 덮어쓰지 않습니다.</p>
            <button disabled={saving || !canConfirm} className="bg-primary text-white font-bold px-6 py-3 rounded-xl disabled:opacity-50">{saving ? '저장 확인 중…' : '이 답변의 확인 의견 저장'}</button>
        </form>}
    </section>;
}

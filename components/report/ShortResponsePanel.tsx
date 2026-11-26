import React, { useEffect, useState } from 'react';
import { ShortResponseService, ShortResponseRequestError } from '../../services/shortResponses';
import type { ResponseHelp, ShortResponseStatus } from '../../types/shortResponse';
import { RESPONSE_HELP, RESPONSE_JUDGMENTS, RESPONSE_RUBRIC } from '../../data/shortResponseRubric';

export default function ShortResponsePanel({ attemptId, studentUid, canSubmit = false }: { attemptId: string; studentUid: string; canSubmit?: boolean }) {
    const [record, setRecord] = useState<ShortResponseStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [opened, setOpened] = useState(false);
    const [answer, setAnswer] = useState('');
    const [help, setHelp] = useState<ResponseHelp | ''>('');
    const [saving, setSaving] = useState(false);
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        let active = true;
        setLoading(true); setRecord(null); setError(''); setAnswer(''); setHelp(''); setOpened(false);
        ShortResponseService.status(attemptId).then(value => { if (active) setRecord(value); })
            .catch(() => { if (active) setError('서술형 기록을 불러오지 못했습니다. 객관식 결과는 계속 볼 수 있습니다.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [attemptId, studentUid, refresh]);
    const submit = async () => {
        if (!record?.task || saving || !answer.trim() || !help) return;
        setSaving(true); setError('');
        try {
            const result = await ShortResponseService.submit({ attemptId, taskVersion: record.task.version, text: answer.trim(), help });
            setRecord(result); setAnswer(''); setHelp('');
        } catch (e) {
            setError(e instanceof ShortResponseRequestError ? e.message : '제출을 확인하지 못했습니다. 입력한 답변은 남아 있습니다. 다시 제출하거나 저장된 기록을 확인해주세요.');
        } finally { setSaving(false); }
    };
    const submission = record?.submission;
    const task = submission?.task || record?.task;
    const recover = async () => {
        if (saving) return; setSaving(true);
        try {
            const next = await ShortResponseService.status(attemptId);
            const changed = next.task && record?.task && next.task.version !== record.task.version;
            setRecord(next);
            setError(changed && !next.submission ? '질문이 변경되었습니다. 입력한 내용은 남아 있습니다. 새 질문을 확인하고 제출해주세요.' : '');
            if (next.submission) { setAnswer(''); setHelp(''); }
        } catch { setError('저장된 기록을 확인하지 못했습니다. 입력한 답변은 남아 있습니다.'); }
        finally { setSaving(false); }
    };
    return <section aria-label="선택적 서술형" className="bg-white p-6 md:p-10 rounded-[2rem] border border-gray-100 space-y-4">
        <h3 className="text-xl font-black text-navy">짧게 설명해 보기 <span className="text-sm font-medium text-gray-500">선택</span></h3>
        <p className="text-sm text-gray-600">글에서 생각의 근거를 찾아 설명하는 추가 활동입니다. 참여하지 않아도 객관식 결과와 상담을 이용할 수 있습니다. 객관식 점수에 합산하지 않습니다.</p>
        {loading && <p role="status">추가 과제를 확인하고 있습니다.</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {error && record?.task && !submission && <button type="button" disabled={saving} className="underline" onClick={() => void recover()}>저장 여부와 질문 다시 확인</button>}
        {!loading && !record && <button type="button" onClick={() => setRefresh(v => v + 1)} className="underline text-navy">다시 불러오기</button>}
        {record?.unavailableReason && <p className="text-sm text-gray-500">{record.unavailableReason}</p>}
        {task && <>
            {submission ? <>
                <p className="font-bold text-navy">질문: {task.prompt}</p>
                <details className="bg-gray-50 p-4 rounded-xl"><summary className="cursor-pointer">{task.source.title} · 지문 다시 보기</summary><p className="mt-3 text-sm whitespace-pre-wrap">{task.source.content}</p></details>
                <h4 className="font-bold text-navy">제출한 답변</h4>
                <p className="whitespace-pre-wrap text-navy">{submission.text}</p>
                <p className="text-xs text-gray-500">도움 여부(응답자 기록): {RESPONSE_HELP[submission.help]} · 객관식 결과를 본 뒤 작성한 답변</p>
                {submission.review ? <div className="border-t pt-4 space-y-3">
                    <h4 className="font-black text-navy">이 서술형 답변을 교사가 확인했습니다</h4>
                    <p className="text-sm text-gray-500">{submission.review.teacherName} · {new Date(submission.review.confirmedAt).toLocaleDateString('ko-KR')} · 아이의 전체 능력 등급이 아닌 이번 답변에서 확인한 내용입니다.</p>
                    {RESPONSE_RUBRIC.map(r => {
                        const review = submission.review!.criteria.find(c => c.criterion === r.criterion);
                        return review && <div key={r.criterion} className="bg-gray-50 p-3 rounded-xl text-sm">
                            <p className="font-bold">{r.label}: {RESPONSE_JUDGMENTS[review.judgment]}</p>
                            {review.studentEvidence && <p className="mt-1 whitespace-pre-wrap">답변에서 확인한 부분: “{review.studentEvidence}”</p>}
                        </div>;
                    })}
                    <p className="text-navy whitespace-pre-wrap">{submission.review.comment}</p>
                </div> : <div className="bg-primary/5 p-4 rounded-xl">
                    <p role="status" className="font-bold text-navy">답변을 저장했습니다. 교사 확인 대기 중입니다.</p>
                    <p className="text-sm mt-2 text-gray-600">확인 의견이 등록되면 여기에 표시됩니다. 제출한 원문은 보존됩니다.</p>
                    <button type="button" className="underline text-sm mt-3" onClick={() => setRefresh(v => v + 1)}>확인 의견 다시 불러오기</button>
                </div>}
            </> : canSubmit && <>
                {!opened ? <button type="button" className="rounded-xl bg-primary text-white font-bold px-5 py-3" onClick={() => setOpened(true)}>짧은 서술형 1문항 답해 보기</button> : <form onSubmit={e => { e.preventDefault(); void submit(); }} className="space-y-4">
                    <p className="font-bold text-navy">{task.prompt}</p>
                    <details className="bg-gray-50 p-4 rounded-xl"><summary className="cursor-pointer">{task.source.title} · 지문 다시 보기</summary><p className="mt-3 text-sm whitespace-pre-wrap">{task.source.content}</p></details>
                    <label className="block font-bold text-navy">나의 설명<textarea aria-label="나의 설명" value={answer} onChange={e => setAnswer(e.target.value)} maxLength={1500} rows={5} disabled={saving} className="block w-full border border-gray-300 rounded-xl p-3 mt-2 font-normal" /></label>
                    <p className="text-xs text-gray-500">2~3문장을 권합니다. 문장 수나 사소한 맞춤법 오류만으로 이해도를 낮게 평가하지 않습니다. 제출한 뒤에는 답변을 바꿀 수 없습니다.</p>
                    <fieldset disabled={saving} className="space-y-2"><legend className="font-bold mb-2">답변할 때 도움을 받았나요?</legend>
                        {Object.entries(RESPONSE_HELP).map(([value, label]) => <label key={value} className="flex gap-2 text-sm"><input type="radio" name={`response-help-${attemptId}`} value={value} checked={help === value} onChange={() => setHelp(value as ResponseHelp)} />{label}</label>)}
                    </fieldset>
                    <div className="flex flex-wrap gap-3">
                        <button disabled={saving || !answer.trim() || !help} className="bg-primary text-white font-bold px-5 py-3 rounded-xl disabled:opacity-50">{saving ? '저장 확인 중…' : '답변 제출'}</button>
                        <button type="button" disabled={saving} onClick={() => setOpened(false)} className="underline">지금은 넘어가기</button>
                    </div>
                    <p className="text-xs text-gray-500">지금은 넘어가도 입력한 내용은 이 화면에 남아 있습니다. 페이지를 닫기 전에 제출해주세요.</p>
                </form>}
            </>}
        </>}
    </section>;
}

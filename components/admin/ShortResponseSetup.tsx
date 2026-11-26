import React, { useState } from 'react';
import { ShortResponseService, ShortResponseRequestError } from '../../services/shortResponses';
import type { TaskConfiguration } from '../../types/shortResponse';

const initialPrompt = '이 글에서 중요하다고 생각한 내용을 한 가지 쓰고, 그렇게 생각한 까닭을 글 속 근거 두 가지로 설명해 주세요. 2~3문장을 권하지만 뜻이 분명하면 문장 수는 달라도 괜찮습니다.';
export default function ShortResponseSetup({ sessionId }: { sessionId: string }) {
    const [config, setConfig] = useState<TaskConfiguration | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [assetId, setAssetId] = useState('');
    const [prompt, setPrompt] = useState(initialPrompt);
    const [understanding, setUnderstanding] = useState('');
    const [evidence, setEvidence] = useState('');
    const [full, setFull] = useState('');
    const [partial, setPartial] = useState('');
    const [reviewed, setReviewed] = useState(false);
    const load = async () => {
        if (busy) return; setBusy(true); setError(''); setMessage(''); setConfig(null); setReviewed(false);
        try {
            const current = await ShortResponseService.configuration(sessionId); setConfig(current);
            setAssetId(current.task?.source.assetId || current.sources[0]?.assetId || '');
            setPrompt(current.task?.prompt || initialPrompt); setUnderstanding(current.task?.expectedUnderstanding || '');
            setEvidence(current.task?.evidenceExamples.join('\n') || ''); setFull(current.task?.fullExample || ''); setPartial(current.task?.partialExample || ''); setReviewed(false);
        } catch (e) { setError(e instanceof ShortResponseRequestError ? e.message : '과제 설정을 불러오지 못했습니다.'); }
        finally { setBusy(false); }
    };
    const source = config?.sources.find(s => s.assetId === assetId);
    const save = async () => {
        if (busy || !config || !source || !reviewed) return; setBusy(true); setError(''); setMessage('');
        try {
            const next = await ShortResponseService.configure({ sessionId, expectedVersion: config.task?.version || '', assetId, sourceHash: source.hash,
                prompt, expectedUnderstanding: understanding, evidenceExamples: evidence.split('\n').map(s => s.trim()).filter(Boolean), fullExample: full, partialExample: partial, reviewed: true });
            setConfig(next); setReviewed(false); setMessage('검토한 1문항을 연결했습니다. 이 지문으로 응시한 학생에게 선택적 과제로 제공됩니다.');
        } catch (e) { setError(e instanceof ShortResponseRequestError ? e.message : '과제 저장을 확인하지 못했습니다. 다시 불러와 확인해주세요.'); }
        finally { setBusy(false); }
    };
    return <details className="mt-5 border-t pt-4"><summary className="cursor-pointer font-bold text-navy">선택적 서술형 1문항 설정</summary>
        <div className="mt-4 space-y-4 text-sm"><p>지문·질문·근거·예시 응답을 검토한 뒤 연결합니다. 후보 초안을 자동 승인하지 않으며 객관식 점수와 분리합니다.</p>
            <button type="button" disabled={busy} onClick={() => void load()} className="underline">{busy ? '처리 중…' : '현재 설정과 승인 지문 불러오기'}</button>
            {error && <p role="alert" className="text-red-600">{error}</p>}{message && <p role="status" className="text-primary font-bold">{message}</p>}
            {config && <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-4">
                <fieldset disabled={busy} className="space-y-4" onChange={() => setReviewed(false)}>
                    <label className="block font-bold">대상 지문<select aria-label="서술형 대상 지문" value={assetId} onChange={e => setAssetId(e.target.value)} className="block border rounded-xl p-3 w-full mt-1">{config.sources.map(s => <option key={s.assetId} value={s.assetId}>{s.title}</option>)}</select></label>
                    {source && <details className="bg-gray-50 p-3 rounded-xl"><summary className="cursor-pointer">대상 지문 원문 확인</summary><p className="mt-3 whitespace-pre-wrap font-normal">{source.content}</p></details>}
                    {[
                        { label: '학생에게 제시할 질문', value: prompt, update: setPrompt }, { label: '이 답변에서 확인할 내용', value: understanding, update: setUnderstanding },
                        { label: '지문에서 그대로 인용한 근거 예시 (두 가지 이상, 줄마다 하나)', value: evidence, update: setEvidence },
                        { label: '확인 예시 응답과 판정 이유', value: full, update: setFull }, { label: '부분 확인 예시 응답과 판정 이유', value: partial, update: setPartial },
                    ].map(field => <label key={field.label} className="block font-bold">{field.label}<textarea aria-label={field.label} value={field.value} rows={3} maxLength={1500} onChange={e => field.update(e.target.value)} className="block font-normal border border-gray-300 rounded-xl p-3 w-full mt-1" /></label>)}
                </fieldset>
                <label className="flex gap-2"><input type="checkbox" checked={reviewed} disabled={busy} onChange={e => setReviewed(e.target.checked)} />현재 지문과 질문의 적합성, 근거와 예시 응답을 검토했습니다.</label>
                <button disabled={busy || !reviewed || !understanding.trim() || !full.trim() || !partial.trim()} className="bg-primary text-white font-bold px-5 py-3 rounded-xl disabled:opacity-50">검토한 과제 연결</button>
            </form>}
        </div>
    </details>;
}

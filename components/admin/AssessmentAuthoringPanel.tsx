import React, { useEffect, useRef, useState } from 'react';
import type { AssessmentPackage, AuthoringState } from '../../types/assessmentAuthoring';
import type { GradeGroupType } from '../../types';
import { inspectAssessmentPackage, parseAssessmentPackage } from '../../utils/assessmentAuthoring';
import { AUTHORING_EXAMPLE, buildAssessmentPrompt } from '../../data/assessmentAuthoringPrompt';
import { AssessmentAuthoringService } from '../../services/assessmentAuthoring';
import { renderPassageContent } from '../../utils/renderPassageContent';
import { ASSESSMENT_CATEGORIES } from '../../utils/assessment';

interface Props { sessionId?: string; onChanged?: (state: AuthoringState) => void; }
const inputClass = 'mt-2 block w-full border border-gray-300 rounded-xl p-3 text-sm font-normal bg-white';
function download(name: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AssessmentAuthoringPanel({ sessionId, onChanged }: Props) {
    const [grade, setGrade] = useState<GradeGroupType>('초등 중학년');
    const [raw, setRaw] = useState('');
    const [draft, setDraft] = useState<AssessmentPackage | null>(null);
    const [saved, setSaved] = useState<AuthoringState | null>(null);
    const [baseId, setBaseId] = useState('');
    const [requestId, setRequestId] = useState(() => crypto.randomUUID());
    const [passageChecks, setPassageChecks] = useState<boolean[]>([]);
    const [questionChecks, setQuestionChecks] = useState<boolean[]>([]);
    const [shortChecked, setShortChecked] = useState(false);
    const [warningsChecked, setWarningsChecked] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const locked = useRef(false), alive = useRef(true);
    const inspection = draft ? inspectAssessmentPackage(draft) : raw ? parseAssessmentPackage(raw) : null;
    const resetChecks = () => { setPassageChecks([]); setQuestionChecks([]); setShortChecked(false); setWarningsChecked(false); };
    const changed = (value: AssessmentPackage) => {
        fileGeneration.current++;
        setDraft(value); setRaw(JSON.stringify(value, null, 2)); setSaved(null); setRequestId(crypto.randomUUID()); resetChecks(); setMessage('내용을 변경했습니다. 새 검토본으로 저장해주세요.');
    };
    useEffect(() => {
        alive.current = true;
        if (sessionId) {
            setBusy(true);
            AssessmentAuthoringService.get(sessionId).then(value => {
                if (!alive.current) return;
                setSaved(value); setDraft(value.package); setRaw(JSON.stringify(value.package, null, 2)); setGrade(value.package.gradeGroup); setBaseId(value.session.sessionId);
            }).catch(failure => { if (alive.current) setError(failure.message); }).finally(() => { if (alive.current) setBusy(false); });
        }
        return () => { alive.current = false; };
    }, [sessionId]);
    const run = async (action: 'save' | 'approve' | 'archive') => {
        if (locked.current || busy || !draft || !inspection?.value || inspection.errors.length) return;
        locked.current = true; setBusy(true); setError(''); setMessage('');
        try {
            let result: AuthoringState;
            if (action === 'save') result = await AssessmentAuthoringService.save({ requestId, package: inspection.value, baseSessionId: baseId });
            else if (!saved) throw new Error('먼저 검토 대기 초안으로 저장해주세요.');
            else if (action === 'archive') result = await AssessmentAuthoringService.archive(saved.session.sessionId, saved.contentHash);
            else result = await AssessmentAuthoringService.approve({ sessionId: saved.session.sessionId, expectedHash: saved.contentHash, passageChecks, questionChecks,
                shortResponseChecked: shortChecked, warningsChecked });
            if (!alive.current) return;
            setSaved(result); setBaseId(result.session.sessionId);
            setMessage(action === 'save' ? '검토 대기 초안으로 저장했습니다. 아직 학생에게 출제되지 않습니다.' : action === 'approve' ? '검토한 원본을 승인했습니다. 같은 문항으로 온라인 평가와 인쇄를 사용할 수 있습니다.' : '반려했습니다. 새 응시에는 사용하지 않습니다.');
            onChanged?.(result);
        } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : '처리하지 못했습니다. 입력은 보존됩니다.'); }
        finally { locked.current = false; if (alive.current) setBusy(false); }
    };
    const loadRaw = () => {
        fileGeneration.current++;
        const result = parseAssessmentPackage(raw);
        if (!result.value) { setError(result.errors.join('\n')); return; }
        setDraft(result.value); setSaved(null); setRequestId(crypto.randomUUID()); resetChecks(); setError(''); setMessage('미리보기에서 본문·정답·근거·보기별 설명을 확인하고 수정해주세요.');
    };
    const fileGeneration = useRef(0);
    const loadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const round = ++fileGeneration.current, file = event.target.files?.[0];
        if (!file) return;
        if (file.size > 250000) { setError('파일은 250KB 이하여야 합니다.'); return; }
        try {
            const content = await file.text();
            if (!alive.current || round !== fileGeneration.current) return;
            setRaw(content); setDraft(null); setSaved(null); setRequestId(crypto.randomUUID()); resetChecks(); setError(''); setMessage('파일을 읽었습니다. 미리보기와 검사 버튼을 눌러 확인해주세요.');
        } catch { if (alive.current && round === fileGeneration.current) setError('파일을 읽지 못했습니다. JSON 내용을 직접 붙여 넣어주세요.'); }
    };
    const patchPassage = (index: number, field: string, value: unknown) => draft && changed({ ...draft, passages: draft.passages.map((p, i) => i === index ? { ...p, [field]: value } : p) });
    const totalQuestions = draft?.passages.reduce((count, p) => count + p.questions.length, 0) || 0;
    const canApprove = saved?.session.status === 'DRAFT' && passageChecks.filter(Boolean).length === draft?.passages.length
        && questionChecks.filter(Boolean).length === totalQuestions && (!draft?.shortResponse || shortChecked) && warningsChecked && !inspection?.errors.length;
    let questionIndex = 0;
    return <section className="bg-white border-2 border-primary/20 rounded-3xl p-5 sm:p-7 space-y-5" aria-label="GPT 문항 초안 가져오기">
        <div><h3 className="font-black text-xl text-navy">GPT로 만든 지문·문항 가져오기</h3>
            <p className="mt-2 text-sm text-gray-600 leading-relaxed">제작 요청문 복사 → GPT에서 지문 먼저 검토 → 문항 제작 → 최종 JSON 가져오기 → 미리보기·수정 → 검토 대기 저장 → 직접 검토 후 승인</p>
            <p className="mt-2 text-xs text-gray-500">GPT를 자동 호출하지 않습니다. 생성 초안은 승인 전 출제되지 않으며, 실제 학생 답안이나 개인정보를 제작 대화에 넣지 마세요.</p></div>
        <details><summary className="font-bold cursor-pointer">1. GPT에 전달할 제작 요청문</summary>
            <label className="block mt-4 text-sm font-bold">제작 대상 학년<select aria-label="제작 대상 학년" value={grade} onChange={e => setGrade(e.target.value as GradeGroupType)} className={inputClass}>
                {['초등 저학년', '초등 중학년', '초등 고학년', '중등'].map(g => <option key={g}>{g}</option>)}
            </select></label>
            <textarea aria-label="GPT 제작 요청문" readOnly value={buildAssessmentPrompt(grade)} rows={7} className={inputClass} />
            <div className="flex flex-wrap gap-3 mt-3">
                <button type="button" className="underline text-sm font-bold" onClick={async () => { try { await navigator.clipboard.writeText(buildAssessmentPrompt(grade)); setMessage('제작 요청문을 복사했습니다. GPT에 붙여 넣어주세요.'); } catch { setError('복사하지 못했습니다. 요청문을 직접 선택해 복사하거나 파일로 내려받아주세요.'); } }}>요청문 복사</button>
                <button type="button" className="underline text-sm font-bold" onClick={() => download('가치인-GPT-문항제작-요청문.txt', buildAssessmentPrompt(grade), 'text/plain;charset=utf-8')}>요청문 파일 받기</button>
            </div>
        </details>
        <details open={!draft}><summary className="font-bold cursor-pointer">2. GPT 결과 붙여 넣기 또는 파일 가져오기</summary>
            <fieldset disabled={busy} className="mt-3 space-y-3">
                <label className="block text-sm font-bold">GPT가 작성한 최종 JSON<textarea aria-label="GPT가 작성한 최종 JSON" rows={7} value={raw} onChange={e => { fileGeneration.current++; setRaw(e.target.value); setDraft(null); setSaved(null); resetChecks(); setRequestId(crypto.randomUUID()); setMessage(''); }} className={`${inputClass} font-mono`} /></label>
                <label className="block text-sm font-bold">JSON 파일<input aria-label="JSON 파일" type="file" accept=".json,application/json" onChange={loadFile} className="mt-2 block max-w-full text-sm" /></label>
                <div className="flex flex-wrap gap-3">
                    <button type="button" disabled={!raw.trim()} onClick={loadRaw} className="rounded-xl bg-navy text-white px-5 py-3 text-sm font-bold disabled:opacity-50">미리보기와 검사</button>
                    <button type="button" disabled={!!baseId} onClick={() => { fileGeneration.current++; setRaw(JSON.stringify(AUTHORING_EXAMPLE, null, 2)); setDraft(null); setSaved(null); resetChecks(); setMessage('입력 형식 예시입니다. 공식 평가 문항이 아니며 실제 출제 전에 별도 제작·검토가 필요합니다.'); }} className="text-sm underline">입력 형식 예시 넣기</button>
                </div>
            </fieldset>
        </details>
        {error && <p role="alert" className="p-4 bg-red-50 text-red-700 text-sm rounded-xl whitespace-pre-wrap">{error}</p>}
        {message && <p role="status" className="p-4 bg-primary/5 text-navy text-sm rounded-xl">{message}</p>}
        {inspection && <div className="text-sm space-y-3">
            {!!inspection.errors.length && <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700"><b>수정이 필요한 항목</b><ul className="list-disc pl-5 mt-2 space-y-1">{inspection.errors.map((error, i) => <li key={i}>{error}</li>)}</ul></div>}
            {!!inspection.warnings.length && <details className="bg-amber-50 rounded-xl p-4" open><summary className="font-bold cursor-pointer">직접 검토할 사항 ({inspection.warnings.length})</summary><ul className="list-disc pl-5 mt-2 space-y-1 text-amber-900">{inspection.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}
        </div>}
        {draft && <fieldset disabled={busy} className="space-y-5 min-w-0">
            <h4 className="text-lg font-black">3. 내용 수정과 직접 검토</h4>
            <p className="text-sm text-gray-500">각 지문의 내용·학년 적합성, 각 문항의 정답·근거·영역·보기를 확인해주세요. 내용을 수정하면 검토 확인은 초기화되며 새 검토본으로 저장합니다.</p>
            <div className="grid sm:grid-cols-2 gap-4">
                <label className="text-sm font-bold">평가 제목<input aria-label="평가 제목" value={draft.title} onChange={e => changed({ ...draft, title: e.target.value })} className={inputClass} /></label>
                <label className="text-sm font-bold">평가 대상 학년<select aria-label="평가 대상 학년" value={draft.gradeGroup} onChange={e => changed({ ...draft, gradeGroup: e.target.value as GradeGroupType })} className={inputClass}>
                    {['초등 저학년', '초등 중학년', '초등 고학년', '중등'].map(g => <option key={g}>{g}</option>)}
                </select></label>
            </div>
            <p className="text-sm font-bold">지문 {draft.passages.length}개 · 객관식 {totalQuestions}문항 · 선택 서술형 {draft.shortResponse ? '1문항' : '없음'}</p>
            <ul aria-label="영역별 문항 수" className="flex flex-wrap gap-2 text-xs">{ASSESSMENT_CATEGORIES.map(category => <li key={category} className="rounded-lg bg-gray-100 px-3 py-2">{category} {draft.passages.flatMap(p => p.questions).filter(q => q.category === category).length}문항</li>)}</ul>
            {draft.passages.map((p, pi) => <details key={pi} open className="rounded-2xl border border-gray-200 p-4 sm:p-5">
                <summary className="font-bold cursor-pointer">지문 {pi + 1}. {p.title}</summary>
                <div className="mt-4 space-y-4">
                    <label className="block text-sm font-bold">지문 {pi + 1} 제목<input aria-label={`지문 ${pi + 1} 제목`} value={p.title} onChange={e => patchPassage(pi, 'title', e.target.value)} className={inputClass} /></label>
                    <label className="block text-sm font-bold">지문 {pi + 1} 주제<input value={p.subject} onChange={e => patchPassage(pi, 'subject', e.target.value)} className={inputClass} /></label>
                    <label className="block text-sm font-bold">지문 {pi + 1} 본문<textarea aria-label={`지문 ${pi + 1} 본문`} rows={5} value={p.content} onChange={e => patchPassage(pi, 'content', e.target.value)} className={inputClass} /></label>
                    <div className="bg-gray-50 rounded-xl p-4 text-sm leading-relaxed whitespace-pre-wrap">{renderPassageContent(p.content)}</div>
                    <label className="block text-sm font-bold">지문 {pi + 1} 제작·출처 메모<textarea value={p.sourceNote} rows={2} onChange={e => patchPassage(pi, 'sourceNote', e.target.value)} className={inputClass} /></label>
                    <label className="flex gap-3 text-sm leading-relaxed"><input type="checkbox" checked={!!passageChecks[pi]} onChange={e => setPassageChecks(previous => Array.from({ length: draft.passages.length }, (_, index) => index === pi ? e.target.checked : !!previous[index]))} className="mt-1" /><span>지문 {pi + 1}의 사실·표현·출처와 학년 적합성을 직접 검토했습니다.</span></label>
                    {p.questions.map((q, qi) => {
                        const index = questionIndex++, label = `지문 ${pi + 1} 문항 ${qi + 1}`;
                        const patch = (field: string, value: unknown) => patchPassage(pi, 'questions', p.questions.map((original, j) => j === qi ? { ...original, [field]: value } : original));
                        return <details key={qi} className="border-t border-gray-200 pt-4"><summary className="cursor-pointer font-bold text-sm">{label} · {q.category} · 정답 {q.answer} · {questionChecks[index] ? '검토 확인됨' : '펼쳐서 검토'}</summary>
                            <div className="space-y-3 mt-3">
                                <label className="block text-sm font-bold">{label} 질문<textarea value={q.question} rows={2} onChange={e => patch('question', e.target.value)} className={inputClass} /></label>
                                <div className="grid sm:grid-cols-3 gap-3">
                                    <label className="text-sm font-bold">평가 영역<select aria-label={`${label} 평가 영역`} value={q.category} onChange={e => patch('category', e.target.value)} className={inputClass}>{['어휘력', '사실적 이해', '추론적 이해', '구조적 이해', '비판적 이해'].map(c => <option key={c}>{c}</option>)}</select></label>
                                    <label className="text-sm font-bold">난도<select value={q.level} onChange={e => patch('level', e.target.value)} className={inputClass}>{['기초', '표준', '심화'].map(level => <option key={level}>{level}</option>)}</select></label>
                                    <label className="text-sm font-bold">정답 번호<select aria-label={`${label} 정답 번호`} value={q.answer} onChange={e => patch('answer', Number(e.target.value))} className={inputClass}>{[1, 2, 3, 4, 5].map(number => <option key={number}>{number}</option>)}</select></label>
                                </div>
                                {q.options.map((option, oi) => <div key={oi} className={`rounded-xl p-3 ${oi === q.answer - 1 ? 'bg-primary/5 border border-primary/20' : 'bg-gray-50'}`}>
                                    <label className="block text-sm font-bold">{label} 보기 {oi + 1}{oi === q.answer - 1 ? ' (정답)' : ''}<input value={option} onChange={e => patch('options', q.options.map((o, i) => i === oi ? e.target.value : o))} className={inputClass} /></label>
                                    <label className="block text-sm mt-2">보기 {oi + 1}이 맞거나 틀린 이유<textarea value={q.optionRationales[oi]} rows={2} onChange={e => patch('optionRationales', q.optionRationales.map((r, i) => i === oi ? e.target.value : r))} className={inputClass} /></label>
                                </div>)}
                                <label className="block text-sm font-bold">{label} 정답 해설<textarea value={q.rationale} rows={2} onChange={e => patch('rationale', e.target.value)} className={inputClass} /></label>
                                <label className="block text-sm font-bold">{label} 지문 근거 인용 (줄마다 하나)<textarea aria-label={`${label} 지문 근거 인용`} value={q.evidenceQuotes.join('\n')} rows={2} onChange={e => patch('evidenceQuotes', e.target.value.split('\n'))} className={inputClass} /></label>
                                <label className="block text-sm font-bold">{label} 영역 선정 이유<textarea value={q.categoryReason} rows={2} onChange={e => patch('categoryReason', e.target.value)} className={inputClass} /></label>
                                <label className="flex gap-3 text-sm leading-relaxed"><input type="checkbox" checked={!!questionChecks[index]} onChange={e => setQuestionChecks(previous => Array.from({ length: totalQuestions }, (_, i) => i === index ? e.target.checked : !!previous[i]))} className="mt-1" /><span>{label}의 정답 유일성·실제 근거·평가 영역·모든 보기를 직접 검토했습니다.</span></label>
                            </div>
                        </details>;
                    })}
                </div>
            </details>)}
            {draft.shortResponse && <details open className="rounded-2xl border border-gray-200 p-5"><summary className="font-bold cursor-pointer">선택 서술형 1문항 · 객관식 점수와 분리</summary>
                <div className="space-y-3 mt-4">
                    <label className="block text-sm font-bold">대상 지문<select value={draft.shortResponse.passageIndex} onChange={e => changed({ ...draft, shortResponse: { ...draft.shortResponse!, passageIndex: Number(e.target.value) } })} className={inputClass}>{draft.passages.map((p, index) => <option key={index} value={index + 1}>{index + 1}. {p.title}</option>)}</select></label>
                    {(['prompt', 'expectedUnderstanding', 'fullExample', 'partialExample'] as const).map((field, index) => <label key={field} className="block text-sm font-bold">{['서술형 질문', '확인할 내용', '확인 예시와 판정 이유', '부분 확인 예시와 판정 이유'][index]}<textarea value={draft.shortResponse![field]} rows={3} onChange={e => changed({ ...draft, shortResponse: { ...draft.shortResponse!, [field]: e.target.value } })} className={inputClass} /></label>)}
                    <label className="block text-sm font-bold">서술형 지문 근거 (줄마다 하나)<textarea value={draft.shortResponse.evidenceExamples.join('\n')} rows={3} onChange={e => changed({ ...draft, shortResponse: { ...draft.shortResponse!, evidenceExamples: e.target.value.split('\n') } })} className={inputClass} /></label>
                    <label className="flex gap-3 text-sm"><input type="checkbox" checked={shortChecked} onChange={e => setShortChecked(e.target.checked)} /><span>서술형 질문·근거·확인 기준·예시의 적합성을 직접 검토했습니다.</span></label>
                </div>
            </details>}
            <label className="flex gap-3 text-sm leading-relaxed"><input type="checkbox" checked={warningsChecked} onChange={e => setWarningsChecked(e.target.checked)} className="mt-1" /><span>검토할 사항을 확인했습니다. 형식 검사나 GPT의 자기 점검만으로 문항 품질이 확정되지 않으며, 실제 예비검사가 필요함을 확인합니다.</span></label>
            {saved && <p className="text-sm font-bold">저장 상태: {saved.session.status === 'APPROVED' ? '승인됨' : saved.session.status === 'ARCHIVED' ? '반려됨' : '검토 대기'}</p>}
            <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => void run('save')} disabled={busy || !!inspection?.errors.length || !!saved} className="bg-navy text-white rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-40">{baseId ? '수정본을 새 검토 대기로 저장' : '검토 대기 초안 저장'}</button>
                <button type="button" onClick={() => void run('approve')} disabled={busy || !canApprove} className="bg-primary text-white rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-40">직접 검토한 원본 승인</button>
                {saved && <><a href={`/print/${saved.session.sessionId}`} target="_blank" rel="noreferrer" className="border border-gray-300 rounded-xl px-5 py-3 text-sm font-bold">같은 원본으로 인쇄 확인</a><button type="button" onClick={() => void run('archive')} disabled={busy || saved.session.status === 'ARCHIVED'} className="text-red-700 text-sm underline">반려</button></>}
                <button type="button" onClick={() => download('가치인-평가-검토본.json', JSON.stringify(draft, null, 2), 'application/json;charset=utf-8')} className="text-sm underline">검토본 파일 받기</button>
            </div>
            {busy && <p role="status" className="text-sm">처리 중입니다. 입력 내용은 유지됩니다.</p>}
        </fieldset>}
    </section>;
}

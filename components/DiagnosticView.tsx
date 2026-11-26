import React, { useState, useEffect, useRef } from 'react';
import type { UserAccount, TestResult } from '../types';
import type { ServerAssessment } from '../types/assessment';
import { AssessmentService, AssessmentRequestError } from '../services/assessment';
import DiagnosticLoading from './diagnostic/DiagnosticLoading';
import DiagnosticTest from './diagnostic/DiagnosticTest';
import DiagnosticResults from './diagnostic/DiagnosticResults';

interface Props {
  user: UserAccount | null;
  onSaveResult: (result: TestResult) => Promise<boolean>;
  onExit: () => void; onCancel: () => void;
}
interface Recovery { requestId: string; attemptId?: string; answers?: Record<number, number>; revision?: number; submitting?: boolean; passageIdx?: number; }
const DiagnosticView: React.FC<Props> = ({ user, onSaveResult, onExit, onCancel }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [assessment, setAssessment] = useState<ServerAssessment | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [passageIdx, setPassageIdx] = useState(0);
  const [answerError, setAnswerError] = useState('');
  const [answerSaving, setAnswerSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finalResult, setFinalResult] = useState<TestResult | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'failed'>('saving');
  const [notice, setNotice] = useState('');
  const [legacyNotice, setLegacyNotice] = useState(false);
  const serverRef = useRef<ServerAssessment | null>(null);
  const draftRef = useRef<Record<number, number>>({});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const finalizing = useRef(false);
  const alive = useRef(false);
  const generation = useRef(0);
  const clockOffset = useRef(0);
  const recovery = useRef<Recovery | null>(null);
  const onSaveRef = useRef(onSaveResult); onSaveRef.current = onSaveResult;
  const key = `assessment_attempt_v2:${user?.uid || ''}`;
  const persist = (patch: Partial<Recovery> = {}) => {
    if (!recovery.current) return;
    recovery.current = { ...recovery.current, ...patch, answers: draftRef.current,
      ...(serverRef.current ? { revision: serverRef.current.revision } : {}) };
    sessionStorage.setItem(key, JSON.stringify(recovery.current));
  };
  const adopt = (next: ServerAssessment) => {
    serverRef.current = next;
    clockOffset.current = next.serverNow - Date.now();
    if (alive.current) setAssessment(next);
  };
  const acceptResult = async (next: ServerAssessment) => {
    const round = generation.current;
    if (!next.result) throw new Error('서버의 확정 결과를 확인하지 못했습니다.');
    const result = { ...next.result, verification: 'SERVER' as const };
    if (alive.current) { setFinalResult(result); setSaveStatus('saving'); }
    try {
      const synced = await onSaveRef.current(result);
      if (round !== generation.current) return;
      if (alive.current) setSaveStatus(synced ? 'saved' : 'failed');
      if (synced) sessionStorage.removeItem(key);
    } catch { if (alive.current && round === generation.current) setSaveStatus('failed'); }
  };
  const flush = async () => {
    const round = generation.current;
    const current = serverRef.current;
    if (!current || current.status !== 'ACTIVE') return;
    const desired = { ...draftRef.current };
    if (JSON.stringify(desired) === JSON.stringify(current.answers)) return;
    if (alive.current) setAnswerSaving(true);
    try {
      const next = await AssessmentService.save(current.attemptId, current.revision, desired);
      if (round !== generation.current) return;
      adopt(next);
      persist();
      if (next.status === 'COMPLETED') { finalizing.current = true; await acceptResult(next); }
      if (alive.current) setAnswerError('');
    } catch (error) {
      if (alive.current && round === generation.current) setAnswerError(error instanceof Error ? error.message : '답안이 아직 서버에 저장되지 않았습니다.');
      throw error;
    } finally { if (alive.current && round === generation.current) setAnswerSaving(false); }
  };
  const enqueue = () => {
    queue.current = queue.current.catch(() => {}).then(flush);
    void queue.current.catch(() => {});
  };
  const submit = async (timeout = false) => {
    const round = generation.current;
    const current = serverRef.current;
    if (!current || finalizing.current) return;
    finalizing.current = true;
    setSubmitting(true);
    persist({ submitting: true });
    try {
      try { await queue.current; await flush(); }
      catch (error) {
        const expired = Date.now() + clockOffset.current >= current.deadlineAt;
        if (!expired && !timeout) throw error;
        if (alive.current) setNotice('제한 시간 전에 서버에 저장된 답안으로 채점했습니다. 연결 중 저장되지 않은 답은 결과에 포함되지 않을 수 있습니다.');
      }
      if (round !== generation.current) return;
      const next = await AssessmentService.submit(current.attemptId);
      if (round !== generation.current) return;
      adopt(next);
      await acceptResult(next);
    } catch (error) {
      if (alive.current && round === generation.current) setAnswerError(error instanceof Error ? error.message : '서버에 제출하지 못했습니다. 다시 시도해주세요.');
      if (round === generation.current) finalizing.current = false;
    } finally { if (alive.current && round === generation.current) setSubmitting(false); }
  };
  useEffect(() => {
    alive.current = true;
    generation.current++;
    finalizing.current = false;
    serverRef.current = null;
    queue.current = Promise.resolve();
    let disposed = false;
    const load = async () => {
      setLoading(true); setLoadError('');
      setAnswerError(''); setFinalResult(null); setSubmitting(false); setAnswerSaving(false);
      if (!user?.uid) { setLoadError('로그인 정보를 확인해주세요.'); setLoading(false); return; }
      try {
        let cached: Recovery | null = null;
        try { cached = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { sessionStorage.removeItem(key); }
        try {
          const legacy = JSON.parse(sessionStorage.getItem('current_session') || 'null');
          setLegacyNotice(legacy?.userId === user.uid && !!legacy.delivery);
        } catch { setLegacyNotice(false); }
        recovery.current = cached && typeof cached.requestId === 'string' ? cached : { requestId: crypto.randomUUID() };
        draftRef.current = cached?.answers || {};
        persist();
        let next: ServerAssessment;
        try { next = recovery.current.attemptId ? await AssessmentService.resume(recovery.current.attemptId) : await AssessmentService.start(recovery.current.requestId); }
        catch (error) {
          if (!(error instanceof AssessmentRequestError) || !recovery.current.attemptId || ![404, 409].includes(error.status)) throw error;
          recovery.current = { requestId: crypto.randomUUID() }; persist();
          next = await AssessmentService.start(recovery.current.requestId);
        }
        if (disposed) return;
        adopt(next);
        const local = cached?.attemptId === next.attemptId && cached.revision === next.revision ? cached.answers || {} : {};
        const valid = Object.fromEntries(Object.entries(local).filter(([id, value]) => {
          const q = next.passages.flatMap(p => p.questions).find(q => String(q.id) === id);
          return q && Number.isInteger(value) && value >= 1 && value <= q.options.length;
        }));
        if (next.serverNow >= next.deadlineAt && cached?.answers && JSON.stringify(cached.answers) !== JSON.stringify(next.answers)) {
          setNotice('제한 시간 전에 서버에 저장된 답안으로 채점했습니다. 연결 중 저장되지 않은 답은 결과에 포함되지 않을 수 있습니다.');
        }
        draftRef.current = next.status === 'ACTIVE' && next.serverNow < next.deadlineAt ? { ...next.answers, ...valid } : next.answers;
        setAnswers(draftRef.current);
        setPassageIdx(Math.min(Math.max(0, cached?.passageIdx || 0), next.passages.length - 1));
        persist({ attemptId: next.attemptId });
        if (next.status === 'COMPLETED') { finalizing.current = true; await acceptResult(next); }
        else if (cached?.submitting || next.serverNow >= next.deadlineAt) void submit(next.serverNow >= next.deadlineAt);
        else if (JSON.stringify(draftRef.current) !== JSON.stringify(next.answers)) enqueue();
      } catch (error) {
        if (!disposed) setLoadError(error instanceof Error ? error.message : '평가 서버에 연결하지 못했습니다.');
      } finally { if (!disposed) setLoading(false); }
    };
    void load();
    return () => { disposed = true; alive.current = false; generation.current++; };
  }, [user?.uid, reloadKey]);
  const choose = (questionId: number, choice: number) => {
    if (!serverRef.current || serverRef.current.status !== 'ACTIVE' || finalizing.current || Date.now() + clockOffset.current >= serverRef.current.deadlineAt) return;
    draftRef.current = { ...draftRef.current, [questionId]: choice };
    setAnswers(draftRef.current); persist(); enqueue();
  };
  const requestSubmit = () => {
    const remaining = assessment?.passages.flatMap(p => p.questions).filter(q => draftRef.current[q.id] === undefined).length || 0;
    if (remaining && !window.confirm(`${remaining}문항에 답하지 않았습니다. 미응답으로 제출할까요?`)) return;
    void submit();
  };
  const move = (next: number) => { setPassageIdx(next); persist({ passageIdx: next }); };
  if (loading) return <DiagnosticLoading status="EXAMINING" debugInfo={null} showInspector={false} onShowInspector={() => {}} />;
  if (loadError) return <main className="min-h-screen flex flex-col items-center justify-center gap-5 p-8 text-center">
    <p role="alert">{loadError}</p><button onClick={() => setReloadKey(k => k + 1)}>다시 불러오기</button><button onClick={onCancel}>돌아가기</button>
  </main>;
  if (finalResult && user) return <><p role="status" className="p-4 text-center text-sm text-gray-600">{notice}</p>
    <DiagnosticResults result={finalResult} user={user} onHome={onExit} saveStatus={saveStatus} onRetrySave={() => {
      if (serverRef.current) void acceptResult(serverRef.current).catch(() => setSaveStatus('failed'));
    }} /></>;
  if (!assessment) return null;
  return <>
    {legacyNotice && <p className="p-3 text-center text-sm bg-amber-50">업데이트 전에 진행한 평가 기록은 보존됩니다. 그 답안은 이번 새 평가에 옮기지 않습니다.</p>}
    <div className="p-3 text-center text-sm bg-white border-b" role="status">
      {answerError || (answerSaving ? '답안을 서버에 저장하고 있습니다.' : '선택한 답은 서버에 저장됩니다. 연결이 끊기면 저장 여부를 확인해주세요.')}
      {answerError && <><button className="ml-3 text-primary font-bold" onClick={enqueue}>답안 저장 재시도</button>
        <button className="ml-3 text-primary font-bold" onClick={() => setReloadKey(k => k + 1)}>서버 기록 다시 불러오기</button></>}
    </div>
    <DiagnosticTest passages={assessment.passages} currentPassageIdx={passageIdx} answers={answers} onAnswer={choose}
      onNextPassage={() => passageIdx < assessment.passages.length - 1 ? move(passageIdx + 1) : requestSubmit()}
      onPrevPassage={() => move(Math.max(0, passageIdx - 1))} onSubmit={requestSubmit}
      deadlineAt={assessment.deadlineAt - clockOffset.current} onTimeUp={() => void submit(true)} />
    {submitting && <div className="fixed inset-0 z-[70] bg-white/90 flex flex-col items-center justify-center"><h3 className="text-xl font-black text-navy">서버에서 답안을 채점하고 있습니다.</h3></div>}
  </>;
};
export default DiagnosticView;

import React, { useEffect, useRef, useState } from 'react';
import type { ConsultationAcademy, ConsultationRequest, UserAccount } from '../types';
import { ConsultationApi } from '../services/consultations';

export default function ConsultationPanel({ user }: { user: UserAccount }) {
    const [academies, setAcademies] = useState<ConsultationAcademy[]>([]);
    const [latest, setLatest] = useState<ConsultationRequest | null>(null);
    const [phone, setPhone] = useState(user.parentPhone || '');
    const [preferred, setPreferred] = useState(user.academyId || '');
    const [message, setMessage] = useState('');
    const [consent, setConsent] = useState(false);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);
    const [newRequest, setNewRequest] = useState(false);
    const requestId = useRef<string | null>(null);
    const owner = useRef(user.uid);
    owner.current = user.uid;

    useEffect(() => {
        let active = true;
        setLoading(true); setError(''); setNewRequest(false); setLatest(null);
        setPhone(user.parentPhone || ''); setPreferred(user.academyId || ''); setConsent(false); setMessage('');
        requestId.current = null;
        Promise.all([ConsultationApi.directory(), ConsultationApi.status()]).then(([directory, status]) => {
            if (!active) return;
            setAcademies(directory); setLatest(status);
            if (!directory.some(a => a.id === user.academyId)) setPreferred('');
            setLoading(false);
        }).catch(() => { if (active) { setError('상담 접수 상태를 불러오지 못했습니다. 다시 확인해주세요.'); setLoading(false); } });
        return () => { active = false; };
    }, [user.uid, reload]);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (sending || !consent || !user.uid) return;
        setSending(true); setError('');
        const uid = user.uid;
        const key = `consultation_request_v1:${uid}`;
        if (!requestId.current) {
            try { requestId.current = sessionStorage.getItem(key); } catch { /* 저장 불가 시 메모리로 재시도 */ }
            requestId.current ||= crypto.randomUUID();
        }
        try { sessionStorage.setItem(key, requestId.current); } catch { /* 개인정보는 저장하지 않는다. */ }
        try {
            const result = await ConsultationApi.create({ requestId: requestId.current, contactPhone: phone,
                preferredAcademyId: preferred, message, sharingConsent: consent });
            if (owner.current !== uid) return;
            setLatest(result); setNewRequest(false);
            try { sessionStorage.removeItem(key); } catch { /* 서버가 접수를 보존한다. */ }
            requestId.current = null;
        } catch (err) {
            if (owner.current === uid) setError(err instanceof Error ? err.message : '접수를 확인하지 못했습니다. 다시 시도해주세요.');
        } finally { if (owner.current === uid) setSending(false); }
    };
    const needsForm = !latest || (newRequest && (latest.status === 'DONE' || !latest.sharingConsentAt));
    const branch = academies.find(a => a.id === latest?.academyId)?.name;
    const beginNewRequest = () => {
        // 완료한 접수의 불확실한 이전 재시도 ID를 새 상담에 재사용하지 않는다.
        requestId.current = crypto.randomUUID();
        setNewRequest(true); setConsent(false);
    };
    return <section id="consultation" aria-labelledby="consultation-heading" className="bg-white p-6 md:p-8 rounded-3xl border border-gray-100 shadow-sm scroll-mt-6">
        <h3 id="consultation-heading" className="text-2xl font-black text-navy mb-3">원하시면 학습 상담을 신청하세요</h3>
        <p className="text-gray-500 mb-5">이번에 푼 문제와 평소 읽기 경험을 함께 살펴봅니다. 상담을 신청하지 않아도 평가 결과는 볼 수 있습니다.</p>
        {loading ? <p role="status">상담 접수를 확인하고 있습니다.</p> : <>
            {latest && !needsForm && <div className="bg-primary/5 rounded-2xl p-5 space-y-2" role="status">
                <p className="font-bold text-navy">{latest.status === 'DONE' ? '상담 완료' : latest.assignedTeacherUid ? '담당 교사 배정 완료' : latest.academyId ? '담당 지점 확인 중' : '본부 접수 완료 · 담당자 배정 대기'}</p>
                <p className="text-sm text-gray-600">접수일: {new Date(latest.requestedAt).toLocaleString('ko-KR')}</p>
                {branch && <p className="text-sm text-navy">담당 지점: {branch}</p>}
                {latest.assignedTeacherName && <p className="text-sm text-navy">담당 교사: {latest.assignedTeacherName}</p>}
                {latest.contactPhone && <p className="text-sm text-gray-600">연락받을 번호: {latest.contactPhone}</p>}
                <button type="button" onClick={() => setReload(v => v + 1)} className="text-primary font-bold text-sm">처리 상태 새로 확인</button>
                {latest.status === 'DONE' && <button type="button" onClick={beginNewRequest} className="ml-4 text-navy font-bold text-sm">새 상담 신청</button>}
                {latest.status === 'PENDING' && !latest.sharingConsentAt && <button type="button" onClick={() => { setNewRequest(true); setConsent(false); }} className="ml-4 text-navy font-bold text-sm">연락처·정보 전달 동의 확인</button>}
            </div>}
            {needsForm && !error.includes('불러오지') && <form onSubmit={submit} className="space-y-4">
                <label className="block text-sm font-bold text-navy">연락받을 보호자 전화번호
                    <input type="tel" required maxLength={25} value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel"
                        className="mt-2 w-full rounded-xl border border-gray-200 p-3" placeholder="010-0000-0000" />
                </label>
                <label className="block text-sm font-bold text-navy">희망 지점 (선택)
                    <select value={preferred} onChange={e => setPreferred(e.target.value)} className="mt-2 w-full rounded-xl border border-gray-200 p-3">
                        <option value="">본부에서 지점을 안내받기</option>
                        {academies.map(a => <option key={a.id} value={a.id}>{a.name}{a.region ? ` · ${a.region}` : ''}</option>)}
                    </select>
                </label>
                <label className="block text-sm font-bold text-navy">궁금한 점 (선택)
                    <textarea maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} rows={3}
                        className="mt-2 w-full rounded-xl border border-gray-200 p-3" placeholder="평소 읽기에서 궁금했던 점을 남겨주세요." />
                </label>
                <label className="flex items-start gap-3 text-sm text-gray-600">
                    <input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" />
                    <span>상담을 위해 본부와 본부가 연결하는 담당 지점에 학생 이름·학년, 보호자 연락처, 문의 내용을 전달하는 데 동의합니다.</span>
                </label>
                <button disabled={sending || !consent} className="bg-secondary text-white rounded-xl px-6 py-3 font-bold disabled:opacity-50">{sending ? '접수 확인 중…' : '상담 신청하기'}</button>
            </form>}
            {error && <div role="alert" className="text-red-600 text-sm mt-4">{error}
                {error.includes('불러오지') && <button onClick={() => setReload(v => v + 1)} className="ml-3 underline">다시 확인</button>}
            </div>}
        </>}
    </section>;
}

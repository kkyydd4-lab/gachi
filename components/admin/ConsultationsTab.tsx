import React, { useState } from 'react';
import type { Academy, ConsultationRequest, UserAccount } from '../../types';
import { ConsultationApi } from '../../services/consultations';
import { isApprovedTeacher } from '../../utils/accessControl';

interface Props {
    requests: ConsultationRequest[];
    academies: Academy[];
    users: UserAccount[];
    loading: boolean;
    loadError: boolean;
    onRefresh: () => Promise<unknown>;
}
export default function ConsultationsTab({ requests, academies, users, loading, loadError, onRefresh }: Props) {
    const [filter, setFilter] = useState<'pending' | 'unassigned' | 'done'>('pending');
    const [choices, setChoices] = useState<Record<string, { academyId: string; teacherUid: string }>>({});
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const teachers = users.filter(isApprovedTeacher);
    const pending = requests.filter(r => r.status === 'PENDING');
    const unassigned = pending.filter(r => !r.assignedTeacherUid);
    const displayed = (filter === 'done' ? requests.filter(r => r.status === 'DONE') : filter === 'unassigned' ? unassigned : pending)
        .slice().sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
    const mutate = async (request: ConsultationRequest, operation: 'assign' | 'complete') => {
        if (busy) return;
        setBusy(request.id); setError(''); setNotice('');
        const choice = choices[request.id] || { academyId: request.academyId || request.preferredAcademyId || '', teacherUid: request.assignedTeacherUid || '' };
        try {
            if (operation === 'assign') await ConsultationApi.assign(request.id, choice.academyId, choice.teacherUid, request.academyId, request.assignedTeacherUid || '');
            else await ConsultationApi.complete(request.id);
            setNotice(operation === 'assign' ? '담당 교사를 배정했습니다.' : '상담을 완료 처리했습니다.');
            await onRefresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : '상담 처리에 실패했습니다.');
            await onRefresh();
        } finally { setBusy(null); }
    };
    return <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-2xl font-black text-navy">학부모 상담 접수</h3>
            <button onClick={() => { setError(''); void onRefresh(); }} className="font-bold text-primary">목록 새로 확인</button>
        </div>
        <p className="text-gray-500 text-sm">신규 방문자의 희망 지점을 확인하고 승인된 담당 교사를 배정하세요. 학생의 소속과 기존 평가 기록은 그대로 보존됩니다.</p>
        <div className="flex flex-wrap gap-3">
            <button onClick={() => setFilter('pending')} aria-pressed={filter === 'pending'} className="rounded-xl bg-white border px-4 py-3 font-bold">대기 {pending.length}건</button>
            <button onClick={() => setFilter('unassigned')} aria-pressed={filter === 'unassigned'} className="rounded-xl bg-white border px-4 py-3 font-bold">담당자 미배정 {unassigned.length}건</button>
            <button onClick={() => setFilter('done')} aria-pressed={filter === 'done'} className="rounded-xl bg-white border px-4 py-3 font-bold">완료 {requests.filter(r => r.status === 'DONE').length}건</button>
        </div>
        {notice && <p role="status" className="text-primary font-bold">{notice}</p>}
        {(error || loadError) && <p role="alert" className="text-red-600">{error || '상담 목록을 불러오지 못했습니다. 다시 확인해주세요.'}</p>}
        {loading ? <p role="status">상담 목록을 불러오고 있습니다.</p> : !loadError && displayed.length === 0 ? <p className="p-8 bg-white rounded-2xl text-gray-500">해당 상담 요청이 없습니다.</p> : <div className="space-y-4">
            {displayed.map(r => {
                const person = users.find(u => u.uid === r.studentUid);
                const choice = choices[r.id] || { academyId: r.academyId || r.preferredAcademyId || '', teacherUid: r.assignedTeacherUid || '' };
                const branch = academies.find(a => a.id === r.academyId)?.name;
                const preferred = academies.find(a => a.id === r.preferredAcademyId)?.name;
                const available = teachers.filter(t => t.academyId === choice.academyId);
                return <article key={r.id} className="p-6 bg-white border border-gray-100 rounded-2xl space-y-4">
                    <div>
                        <h4 className="text-lg font-black text-navy">{r.studentName} · {r.grade || person?.grade || '학년 미기록'}</h4>
                        <p className="text-sm text-gray-500">접수: {new Date(r.requestedAt).toLocaleString('ko-KR')}</p>
                        <p className="text-sm text-navy">보호자 연락처: {r.contactPhone || person?.parentPhone || '기록 없음'}</p>
                        <p className="text-sm text-navy">희망 지점: {preferred || '본부 안내 요청'}</p>
                        <p className="text-sm text-navy">담당: {branch || '지점 미배정'} · {r.assignedTeacherName || '교사 미배정'}</p>
                        {r.message && <p className="text-sm text-gray-600 whitespace-pre-wrap mt-2">{r.message}</p>}
                    </div>
                    {!r.sharingConsentAt && <p className="text-amber-700 text-sm">이전 방식의 접수입니다. 기존 소속 지점에서 처리하거나 보호자에게 새 상담 신청을 안내하세요.</p>}
                    {r.status === 'PENDING' ? <div className="flex flex-wrap gap-3 items-end">
                        <label className="text-sm font-bold text-navy">담당 지점
                            <select aria-label={`${r.studentName} 담당 지점`} value={choice.academyId} disabled={!!busy}
                                onChange={e => setChoices(v => ({ ...v, [r.id]: { academyId: e.target.value, teacherUid: '' } }))} className="block mt-1 border rounded-xl p-3">
                                <option value="">지점 선택</option>
                                {academies.filter(a => r.sharingConsentAt || a.id === person?.academyId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                            </select>
                        </label>
                        <label className="text-sm font-bold text-navy">담당 교사
                            <select aria-label={`${r.studentName} 담당 교사`} value={choice.teacherUid} disabled={!!busy || !choice.academyId}
                                onChange={e => setChoices(v => ({ ...v, [r.id]: { ...choice, teacherUid: e.target.value } }))} className="block mt-1 border rounded-xl p-3">
                                <option value="">{available.length ? '승인된 교사 선택' : '승인된 교사 없음'}</option>
                                {available.map(t => <option key={t.uid} value={t.uid}>{t.name}</option>)}
                            </select>
                        </label>
                        <button disabled={!!busy || !choice.academyId || !choice.teacherUid} onClick={() => void mutate(r, 'assign')} className="bg-navy text-white px-4 py-3 rounded-xl font-bold disabled:opacity-50">배정 저장</button>
                        <button disabled={!!busy} onClick={() => void mutate(r, 'complete')} className="border text-navy px-4 py-3 rounded-xl font-bold disabled:opacity-50">상담 완료</button>
                    </div> : <p className="text-sm text-primary">완료: {r.completedAt ? new Date(r.completedAt).toLocaleString('ko-KR') : '이전 완료 기록'}</p>}
                </article>;
            })}
        </div>}
    </section>;
}

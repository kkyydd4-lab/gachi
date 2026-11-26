import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthService, AcademyService } from '../services/api';
import { normalizeAcademyCode } from '../utils/accessControl';
import { isParentSignupReady, parentEntryPolicy } from '../data/parentEntryPolicy';
import type { UserAccount } from '../types';

interface Props { onLogin: (user: UserAccount) => void; }
const fieldClass = 'w-full mt-2 rounded-xl border border-gray-300 p-3 bg-white focus:ring-2 focus:ring-primary/20 outline-none';

export default function ParentSignupView({ onLogin }: Props) {
    const [step, setStep] = useState(1);
    const [form, setForm] = useState({ name: '', grade: '', academyCode: '', id: '', password: '' });
    const [agreed, setAgreed] = useState(false);
    const [guardian, setGuardian] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [created, setCreated] = useState(false);
    const locked = useRef(false);
    const ready = isParentSignupReady();
    const change = (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setForm(previous => ({ ...previous, [event.target.name]: event.target.value }));
    const next = (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.name.trim() || !form.grade) { setError('자녀 이름과 학년을 입력해주세요.'); return; }
        setError(''); setStep(2);
    };
    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (locked.current) return;
        if (!ready) { setError('현재 온라인 가입을 준비하고 있습니다. 기존 계정으로 로그인해주세요.'); return; }
        const id = form.id.trim().toLowerCase();
        if (!/^[a-z0-9_-]{3,32}$/.test(id)) { setError('아이디는 영문·숫자·밑줄·하이픈으로 3~32자 입력해주세요.'); return; }
        if (form.password.length < 6) { setError('비밀번호는 6자 이상 입력해주세요.'); return; }
        if (!created && (!guardian || !agreed)) { setError('보호자 확인과 개인정보 수집·이용 동의를 확인해주세요.'); return; }
        locked.current = true; setBusy(true); setError('');
        try {
            if (!created) {
                const code = normalizeAcademyCode(form.academyCode);
                const academy = code ? await AcademyService.validateAcademyCode(code) : null;
                if (code && !academy) throw new Error('지점 코드를 다시 확인하거나 비워두세요.');
                const now = new Date().toISOString();
                const success = await AuthService.signup({
                    id, password: form.password, name: form.name.trim(), grade: form.grade, role: 'STUDENT',
                    school: '', phone: '', parentPhone: '', academyId: academy?.id || '', academyJoinCode: code,
                    signupDate: now, consentAgreedAt: now, consentScope: 'DIAGNOSTIC_V1',
                    consentVersion: parentEntryPolicy.version, guardianDeclaredAt: now,
                });
                if (!success) throw new Error('가입을 완료하지 못했습니다. 입력 정보와 연결 상태를 확인해주세요.');
                setCreated(true);
            }
            const user = await AuthService.login(id, form.password);
            if (!user) throw new Error('계정은 생성되었지만 로그인하지 못했습니다. 다시 로그인해주세요.');
            onLogin(user);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : '진행하지 못했습니다. 다시 시도해주세요.');
        } finally { locked.current = false; setBusy(false); }
    };
    return <main className="min-h-screen bg-background-light px-5 py-8 sm:py-12 text-navy">
        <div className="max-w-lg mx-auto">
            <Link to="/" className="text-sm text-gray-500 underline">평가 안내로 돌아가기</Link>
            <h1 className="text-2xl sm:text-3xl font-black mt-6">자녀 읽기 평가 준비</h1>
            <p className="mt-3 text-gray-600 text-sm leading-relaxed">보호자가 준비하고 자녀가 직접 응시하는 계정입니다. 결과를 다시 확인할 수 있도록 아이디와 비밀번호를 보관해주세요.</p>
            {!ready && <div role="status" className="mt-6 rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm leading-relaxed text-amber-900">현재 온라인 가입을 준비하고 있습니다. 아래에서 필요한 정보를 확인할 수 있으며, 기존 계정은 로그인할 수 있습니다.</div>}
            <div className="flex gap-2 mt-6 mb-6" aria-label={`${step}/2 단계`}>
                {['자녀 정보', '계정과 동의'].map((label, index) => <span key={label} className={`flex-1 border-b-2 pb-3 text-sm font-bold ${step === index + 1 ? 'border-primary text-primary' : 'border-gray-200 text-gray-500'}`}>{index + 1}. {label}</span>)}
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 text-red-700 text-sm p-4 mb-4">{error}</p>}
            {step === 1 ? <form onSubmit={next} className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-5">
                <label className="block font-bold text-sm">자녀 이름<input name="name" value={form.name} onChange={change} maxLength={60} required className={fieldClass} autoComplete="off" /></label>
                <label className="block font-bold text-sm">자녀 학년<select name="grade" value={form.grade} onChange={change} required className={fieldClass}>
                    <option value="">학년을 선택해주세요</option>
                    {['초등', '중등'].flatMap((school, index) => Array.from({ length: index === 0 ? 6 : 3 }, (_, grade) => <option key={`${school}${grade}`}>{school} {grade + 1}학년</option>))}
                </select></label>
                <details><summary className="text-sm font-bold cursor-pointer">다니는 지점이 있나요? (선택)</summary>
                    <label className="block mt-4 text-sm font-bold">지점 코드<input name="academyCode" value={form.academyCode} onChange={change} maxLength={64} className={fieldClass} autoComplete="off" /></label>
                    <p className="mt-2 text-xs text-gray-500 leading-relaxed">지점에서 받은 코드가 있으면 입력해주세요. 소속 지점의 승인된 교사가 결과를 확인할 수 있습니다. 코드 없이도 진단 계정을 준비할 수 있습니다.</p>
                </details>
                <p className="text-sm text-gray-500 leading-relaxed">학교명과 학생·보호자 전화번호는 여기서 받지 않습니다. 연락처는 상담을 신청할 때 입력합니다.</p>
                <button className="w-full bg-navy text-white rounded-xl p-4 font-bold" type="submit">계정 정보로 다음</button>
            </form> : <form onSubmit={submit} className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-5">
                {created && <p role="status" className="text-sm text-green-800 bg-green-50 p-4 rounded-xl">계정이 생성되었습니다. 가입을 다시 하지 않고 로그인만 재시도합니다.</p>}
                <fieldset disabled={busy} className="space-y-5">
                    <label className="block font-bold text-sm">아이디<input name="id" value={form.id} onChange={change} readOnly={created} required autoComplete="username" className={fieldClass} maxLength={32} autoCapitalize="none" spellCheck={false} /></label>
                    <p className="text-xs text-gray-500">영문·숫자·밑줄·하이픈 3~32자</p>
                    <label className="block font-bold text-sm">비밀번호<input name="password" type="password" value={form.password} onChange={change} required minLength={6} autoComplete={created ? 'current-password' : 'new-password'} className={fieldClass} /></label>
                    {!created && <>
                        <section className="rounded-xl bg-gray-50 p-4 text-sm text-gray-600 leading-relaxed space-y-2" aria-label="개인정보 수집·이용 안내">
                            <h2 className="font-bold text-navy">읽기 평가를 위한 개인정보 안내</h2>
                            <p>수집 항목: 자녀 이름·학년, 계정 정보, 진단 응답·결과, 선택 서술형 원문·도움 여부. 지점 코드를 입력하면 소속 지점도 저장합니다.</p>
                            <p>목적: 응시 식별, 결과 저장·열람, 신청한 서술형에 대한 교사 확인. 이 가입은 AI 학습 기능 이용 동의를 포함하지 않습니다.</p>
                            <p>보유 기간: {parentEntryPolicy.retention || '운영 정책 확정 후 안내 예정'}</p>
                            <p>열람·삭제 요청: {parentEntryPolicy.privacyContact || '요청 창구 확정 후 안내 예정'}</p>
                            <p>동의를 거부할 수 있으며, 동의하지 않으면 진단 계정을 생성할 수 없습니다. 상담은 별도로 신청하고 동의합니다.</p>
                            {parentEntryPolicy.privacyPolicyUrl && <a href={parentEntryPolicy.privacyPolicyUrl} target="_blank" rel="noreferrer" className="inline-block underline text-primary">개인정보 처리방침 보기</a>}
                        </section>
                        <label className="flex gap-3 text-sm leading-relaxed"><input type="checkbox" checked={guardian} onChange={event => setGuardian(event.target.checked)} className="mt-1 shrink-0" /><span>저는 자녀의 법정대리인으로 가입 내용을 확인합니다.</span></label>
                        <label className="flex gap-3 text-sm leading-relaxed"><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} className="mt-1 shrink-0" /><span>[필수] 읽기 평가를 위한 개인정보 수집·이용에 동의합니다.</span></label>
                    </>}
                </fieldset>
                <button type="submit" disabled={!ready || busy || (!created && (!agreed || !guardian))} className="w-full bg-navy text-white rounded-xl p-4 font-bold disabled:opacity-50">{busy ? '진행 중…' : !ready ? '온라인 가입 준비 중' : created ? '로그인 다시 시도' : '계정 만들고 평가로 이동'}</button>
                {!created && <button type="button" disabled={busy} onClick={() => { setStep(1); setError(''); }} className="w-full text-sm underline text-gray-500">자녀 정보 수정</button>}
            </form>}
            <p className="mt-6 text-center text-sm text-gray-500"><Link to="/login?next=diagnostic" className="underline font-bold">기존 계정으로 평가 시작</Link></p>
        </div>
    </main>;
}

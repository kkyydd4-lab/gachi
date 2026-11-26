import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserAccount } from '../types';
import { AuthService } from '../services/api';

interface Props {
    onLogin: (user: UserAccount) => void;
    onGoSignup: () => void;
    staff?: boolean;
}

export default function LoginView({ onLogin, onGoSignup, staff = false }: Props) {
    const [userId, setUserId] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const locked = useRef(false);
    const signIn = async (event: React.FormEvent) => {
        event.preventDefault();
        if (locked.current) return;
        if (!userId.trim() || !password) { setError('아이디와 비밀번호를 입력해주세요.'); return; }
        locked.current = true; setBusy(true); setError('');
        try {
            const user = await AuthService.login(userId.trim(), password);
            if (!user) throw new Error('아이디와 비밀번호를 확인해주세요.');
            onLogin(user);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : '로그인하지 못했습니다. 다시 시도해주세요.');
        } finally { locked.current = false; setBusy(false); }
    };
    return <main className="min-h-screen bg-background-light px-5 py-12 sm:py-20 text-navy">
        <div className="max-w-md mx-auto">
            <Link to="/" className="font-black text-xl">가치인 읽기 평가</Link>
            <h1 className="text-3xl font-black mt-10">{staff ? '교사·본부 로그인' : '다시 오셨군요'}</h1>
            <p className="text-sm text-gray-600 mt-3 mb-8 leading-relaxed">{staff ? '업무용 계정으로 로그인해주세요. 교사는 본부에서 소속과 이용 권한을 승인한 뒤 이용할 수 있습니다.' : '평가를 준비할 때 만든 계정으로 로그인하면 자녀의 읽기 결과를 다시 확인할 수 있습니다.'}</p>
            <form onSubmit={signIn} className="bg-white p-6 rounded-2xl border border-gray-200 space-y-5">
                {error && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl p-3">{error}</p>}
                <fieldset disabled={busy} className="space-y-5">
                    <label className="block font-bold text-sm">아이디<input value={userId} onChange={event => setUserId(event.target.value)} required autoComplete="username" autoCapitalize="none" spellCheck={false} className="mt-2 w-full rounded-xl border border-gray-300 p-3" /></label>
                    <label className="block font-bold text-sm">비밀번호<input value={password} onChange={event => setPassword(event.target.value)} required type="password" autoComplete="current-password" className="mt-2 w-full rounded-xl border border-gray-300 p-3" /></label>
                </fieldset>
                <button type="submit" disabled={busy} className="w-full rounded-xl bg-navy text-white p-4 font-bold disabled:opacity-50">{busy ? '로그인 중…' : '로그인'}</button>
            </form>
            <button onClick={onGoSignup} disabled={busy} className="mt-4 w-full rounded-xl border border-gray-300 bg-white p-4 font-bold">{staff ? '교사 가입 요청' : '처음 방문했어요 · 평가 준비'}</button>
            <Link to="/" className="block mt-6 text-center text-sm text-gray-500 underline">평가 안내로 돌아가기</Link>
            <Link to={staff ? '/login' : '/staff/login'} className="block mt-8 text-center text-xs text-gray-500 underline">{staff ? '학부모·학생 계정 로그인' : '교사·본부 업무용 로그인'}</Link>
        </div>
    </main>;
}

import React, { useState } from 'react';
import { UserAccount } from '../types';
import { AuthService } from '../services/api';
interface Props { user: UserAccount; onLogout: () => void; onRefresh: (user: UserAccount) => void; }
const TeacherApprovalView: React.FC<Props> = ({ user, onLogout, onRefresh }) => {
    const [checking, setChecking] = useState(false);
    const [message, setMessage] = useState('');
    const refresh = async () => {
        if (!user.uid || checking) return;
        setChecking(true);
        try {
            const latest = await AuthService.getUserByUid(user.uid);
            if (!latest) { setMessage('계정 정보를 확인하지 못했습니다. 다시 로그인해주세요.'); return; }
            onRefresh(latest);
            if (latest.teacherApproval !== 'APPROVED') setMessage('아직 이용 승인이 완료되지 않았습니다.');
        } finally { setChecking(false); }
    };
    return <main className="min-h-screen bg-background-light flex items-center justify-center p-6">
        <section className="max-w-lg w-full bg-white rounded-3xl p-8 space-y-5 border border-gray-100 shadow-sm">
            <h1 className="text-2xl font-black text-navy">{user.teacherApproval === 'REJECTED' ? '교사 가입 요청 확인이 필요합니다' : '교사 이용 승인을 기다리고 있습니다'}</h1>
            <p className="text-gray-600 leading-relaxed">{user.name}님, 본부에서 소속 지점과 교사 권한을 확인한 뒤 이용할 수 있습니다. 가입 코드 입력만으로 학생 정보에 접근할 수는 없습니다.</p>
            <p className="text-sm text-gray-500">기존 교사 계정도 본부의 이용 승인이 필요합니다. 승인 여부가 바뀌면 화면에 반영됩니다.</p>
            {message && <p role="status" className="text-sm text-navy">{message}</p>}
            <button onClick={refresh} disabled={checking} className="bg-primary text-white rounded-xl px-5 py-3 font-bold disabled:opacity-50">{checking ? '확인 중...' : '승인 상태 다시 확인'}</button>
            <button onClick={onLogout} className="ml-4 text-gray-500 font-bold">로그아웃</button>
        </section>
    </main>;
};
export default TeacherApprovalView;

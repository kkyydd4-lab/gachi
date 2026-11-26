import React from 'react';

interface AdminHeaderProps {
    onBack: () => void;
    setShowSettingsModal: (show: boolean) => void;
    tab: string;
    setTab: (tab: any) => void;
}

const AdminHeader: React.FC<AdminHeaderProps> = ({
    onBack,
    setShowSettingsModal,
    tab,
    setTab
}) => {
    return (
        <header className="bg-navy text-white shadow-xl sticky top-0 z-50">
            <div className="max-w-6xl mx-auto p-4 md:p-6">
                <div className="flex justify-between items-center mb-4">
                    <div className="flex items-center gap-4">
                        <button onClick={onBack} className="hover:bg-white/10 p-2 rounded-full transition-colors">
                            <span className="material-symbols-outlined">arrow_back</span>
                        </button>
                        <div>
                            <h1 className="text-xl font-black tracking-tight">문해력 출제 관리자</h1>
                            <p className="text-white/50 text-[10px] font-bold uppercase tracking-widest">Unified Curriculum Editor</p>
                        </div>
                    </div>
                    <button onClick={() => setShowSettingsModal(true)} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all">
                        <span className="material-symbols-outlined text-lg">settings</span>
                    </button>
                </div>

                {/* 탭 네비게이션 */}
                <div className="flex gap-2 overflow-x-auto pb-1">
                    <button data-tab="dashboard" onClick={() => setTab('dashboard')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'dashboard' ? 'bg-white text-navy shadow-lg' : 'text-white/60 hover:text-white hover:bg-white/10'}`}>
                        <span className="material-symbols-outlined text-sm mr-1 align-middle">dashboard</span>
                        대시보드
                    </button>
                    <button onClick={() => setTab('review')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'review' ? 'bg-secondary text-white shadow-lg' : 'text-white/60 hover:text-white hover:bg-white/10'}`}>
                        <span className="material-symbols-outlined text-sm mr-1 align-middle">fact_check</span>
                        문항 검토
                    </button>
                    <button onClick={() => setTab('analytics')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'analytics' ? 'bg-secondary text-white shadow-lg' : 'text-white/60 hover:text-white hover:bg-white/10'}`}>
                        <span className="material-symbols-outlined text-sm mr-1 align-middle">analytics</span>
                        분석
                    </button>
                    <button onClick={() => setTab('shortResponses')} className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap ${tab === 'shortResponses' ? 'bg-secondary text-white' : 'text-white/60 hover:bg-white/10'}`}>서술형 확인</button>
                    <div className="flex-1"></div>
                    <button onClick={() => setTab('consultations')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'consultations' ? 'bg-secondary text-white' : 'text-white/60 hover:bg-white/10'}`}>
                        상담 접수
                    </button>
                    <button onClick={() => setTab('users')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'users' ? 'bg-gray-600 text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/10'}`}>
                        회원
                    </button>
                    <button onClick={() => setTab('academy')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'academy' ? 'bg-gray-600 text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/10'}`}>
                        학원
                    </button>
                    <button onClick={() => setTab('ops')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'ops' ? 'bg-gray-600 text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/10'}`}>
                        가맹 운영
                    </button>
                    <button onClick={() => setTab('manuals')} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${tab === 'manuals' ? 'bg-gray-600 text-white shadow-lg' : 'text-white/40 hover:text-white hover:bg-white/10'}`}>
                        운영 매뉴얼
                    </button>
                </div>
            </div>
        </header>
    );
};

export default AdminHeader;

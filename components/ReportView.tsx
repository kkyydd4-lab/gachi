import React, { useState, useCallback, useRef, useEffect } from 'react';
import { ViewState, UserAccount, WrongAnswerRecord, Writing, ReadingLog } from '../types';
import { AuthService, WritingService, ReadingLogService } from '../services/api';
import ConsultationPanel from './ConsultationPanel';
import { describeAssessment, ASSESSMENT_CATEGORIES } from '../utils/assessment';
import LiteracyBands from './report/LiteracyBands';
import ParentReportSummary from './report/ParentReportSummary';
import ShortResponsePanel from './report/ShortResponsePanel';
interface ReportViewProps {
  user: UserAccount | null;
  currentView: ViewState;
  setView: (view: ViewState) => void;
  onLogout: () => void;
  onStartTest: () => void;
  onOpenWriting?: () => void; // 글쓰기 노트 화면으로 이동
  onOpenReading?: (book?: { bookTitle: string; author?: string }) => void; // 독서 기록장으로 이동 (추천 도서 프리필 지원)
  onOpenLearning?: () => void;
  showLearningRecords?: boolean;
  isTeacherView?: boolean; // 선생님 상담 모드에서 렌더링될 때 true (코멘트 작성 가능)
}

const LOGO_URL = "https://lh3.googleusercontent.com/u/0/d/16S6A8l-NgtMiOb8mjf1-hLv0AgxnX-dc=w1000-h1000";

const ReportView: React.FC<ReportViewProps> = ({ user, onLogout, onStartTest, onOpenWriting, onOpenReading, onOpenLearning, isTeacherView = false, showLearningRecords = isTeacherView }) => {
  const hasResult = !!user?.testResult;
  const bookSectionRef = useRef<HTMLDivElement>(null);

  // 월간 리포트: 선생님 코멘트 (상담 모드에서 작성 → 학부모 화면에 노출)
  const [teacherNote, setTeacherNote] = useState(user?.testResult?.teacherNote || '');
  const [noteStatus, setNoteStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const handleSaveNote = async () => {
    if (!user?.uid) return;
    setNoteStatus('saving');
    const ok = await AuthService.updateTestResultNote(user.uid, teacherNote);
    setNoteStatus(ok ? 'saved' : 'idle');
  };

  // 오답 복습 모드
  const [retryMode, setRetryMode] = useState(false);
  const [retryAnswers, setRetryAnswers] = useState<Record<number, number>>({});
  const [retryRevealed, setRetryRevealed] = useState<Set<number>>(new Set());

  const wrongAnswers = user?.testResult?.wrongAnswers || [];
  const retryCorrectCount = wrongAnswers.filter(w => retryAnswers[w.questionId] === w.correctAnswer).length;
  const retryComplete = Object.keys(retryAnswers).length === wrongAnswers.length;

  const handleRetryAnswer = useCallback((questionId: number, choice: number) => {
    if (retryRevealed.has(questionId)) return; // 이미 확인한 문항은 변경 불가
    setRetryAnswers(prev => ({ ...prev, [questionId]: choice }));
  }, [retryRevealed]);

  const handleReveal = useCallback((questionId: number) => {
    setRetryRevealed(prev => new Set(prev).add(questionId));
  }, []);

  const resetRetry = useCallback(() => {
    setRetryAnswers({});
    setRetryRevealed(new Set());
  }, []);

  const displayCompetencies = ASSESSMENT_CATEGORIES.map(label => {
    const item = user?.testResult?.competencies.find(c => c.label === label);
    return item ? { ...item, score: item.total ? Math.round(item.correct / item.total * 100) : 0 }
      : { label, score: 0, correct: 0, total: 0 };
  });
  const evaluatedCompetencies = displayCompetencies.filter(c => c.total > 0);
  const unevaluatedCompetencies = displayCompetencies.filter(c => c.total === 0);
  const expertOpinion = user?.testResult ? describeAssessment(user.testResult) : null;

  // 이번 달 쓴 글 + 읽은 책 (월간 리포트 항목)
  const [monthlyWritings, setMonthlyWritings] = useState<Writing[]>([]);
  const [monthlyReadings, setMonthlyReadings] = useState<ReadingLog[]>([]);
  useEffect(() => {
    const loadMonthly = async () => {
      if (!user?.uid || !showLearningRecords) return;
      const now = new Date();
      const thisMonth = (dateStr: string) => {
        const d = new Date(dateStr);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      };
      const [allWritings, allReadings] = await Promise.all([
        WritingService.getByStudent(user.uid),
        ReadingLogService.getByStudent(user.uid),
      ]);
      setMonthlyWritings(allWritings.filter(w => thisMonth(w.submittedAt)));
      setMonthlyReadings(allReadings.filter(r => thisMonth(r.finishedAt)));
    };
    loadMonthly();
  }, [user?.uid, showLearningRecords]);

  return (
    <div className="flex min-h-screen w-full bg-background-light font-display">
      {/* Sidebar (Tablet/Desktop) */}
      <aside className="hidden md:flex flex-col w-72 bg-white border-r border-gray-100 p-8 sticky top-0 h-screen">
        <div className="flex items-center gap-3 mb-16">
          <img
            src={LOGO_URL}
            alt="logo"
            className="h-10 w-10 object-contain"
          />
          <h1 className="text-navy font-black text-2xl tracking-tighter uppercase">Gachi In</h1>
        </div>

        <nav className="flex-1 space-y-3">
          {[
            { icon: 'dashboard', label: showLearningRecords ? '평가와 학습 기록' : '읽기 평가 결과', active: true, onClick: undefined, comingSoon: false },
            { icon: 'quiz', label: '문해력 평가', active: false, onClick: onStartTest, comingSoon: false },
            ...(showLearningRecords && onOpenWriting ? [{ icon: 'edit_note', label: '글쓰기 노트', active: false, onClick: onOpenWriting, comingSoon: false }] : []),
            ...(showLearningRecords && onOpenReading ? [{ icon: 'book_2', label: '독서 기록장', active: false, onClick: () => onOpenReading(), comingSoon: false }] : []),
            ...(onOpenLearning && user?.consentScope !== 'DIAGNOSTIC_V1' ? [{ icon: 'book', label: showLearningRecords ? '평가 결과로 돌아가기' : '기존 학습 기록', active: false, onClick: onOpenLearning, comingSoon: false }] : []),
            ...(!isTeacherView && hasResult ? [{ icon: 'support_agent', label: '학습 상담', active: false, onClick: () => document.getElementById('consultation')?.scrollIntoView({ behavior: 'smooth' }), comingSoon: false }] : []),
          ].map(item => (
            <button type="button"
              key={item.label}
              onClick={item.comingSoon ? undefined : item.onClick}
              className={`w-full text-left flex items-center gap-4 p-4 rounded-2xl transition-all ${item.comingSoon
                ? 'text-gray-300 cursor-not-allowed'
                : `cursor-pointer ${item.active ? 'bg-primary/10 text-primary font-black shadow-sm' : 'text-gray-400 hover:bg-gray-50'}`
                }`}
            >
              <span className="material-symbols-outlined">{item.icon}</span>
              <span className="text-base">{item.label}</span>
              {item.comingSoon && (
                <span className="ml-auto text-[10px] font-black bg-gray-100 text-gray-400 px-2 py-1 rounded-full">준비중</span>
              )}
            </button>
          ))}
        </nav>

        <button
          onClick={onLogout}
          className="mt-auto flex items-center gap-4 p-4 text-red-400 font-bold hover:bg-red-50 rounded-2xl transition-all"
        >
          <span className="material-symbols-outlined">logout</span>
          로그아웃
        </button>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 md:p-12 lg:p-20 max-w-7xl mx-auto w-full overflow-y-auto custom-scrollbar">
        {/* Profile Section */}
        <section className="bg-white rounded-[3rem] p-6 sm:p-10 mb-10 border border-gray-100 shadow-sm flex flex-col lg:flex-row items-center gap-6 lg:gap-8">
          <div aria-hidden="true" className="rounded-full h-24 w-24 bg-primary/5 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-primary text-5xl">person</span>
          </div>
          <div className="text-center lg:text-left flex-1 min-w-0 w-full lg:w-auto">
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-navy mb-3 tracking-tight break-keep">{user?.name || '가치인'} 학생의 {showLearningRecords ? '평가와 학습 기록' : '읽기 평가'}</h2>
            <p className="text-gray-400 text-base sm:text-lg font-bold break-keep">{user?.school} · {user?.grade}</p>
          </div>
          <div className="flex gap-4 w-full lg:w-auto justify-center flex-wrap shrink-0">
            <div className="bg-navy/5 px-6 py-4 rounded-3xl text-center flex-1 lg:flex-none min-w-[120px]">
              <p className="text-navy/40 text-[10px] font-black tracking-widest uppercase mb-1">Diagnosis</p>
              <p className="text-navy font-black text-xl">{hasResult ? '응답 채점 완료' : '평가 대기'}</p>
            </div>
            <div className="bg-primary/5 px-6 py-4 rounded-3xl text-center flex-1 lg:flex-none min-w-[120px]">
              <p className="text-primary/60 text-[10px] font-black tracking-widest uppercase mb-1">정답 수</p>
              <p className="text-navy font-black text-xl">{expertOpinion ? `${expertOpinion.correct}/${expertOpinion.total} 정답` : '-'}</p>
            </div>
          </div>
        </section>

        {!hasResult ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
            {/* Promo Card 1: Bloom's Taxonomy */}
            <div className="bg-navy rounded-[3.5rem] p-12 md:p-16 text-white relative overflow-hidden shadow-2xl shadow-navy/30 flex flex-col justify-center min-h-[450px]">
              <div className="absolute top-0 right-0 w-80 h-80 bg-primary/20 rounded-full blur-[100px] -mr-40 -mt-40"></div>
              <p className="text-primary text-sm font-black tracking-[0.3em] uppercase mb-6">읽기 학습의 출발점</p>
              <h3 className="text-4xl font-black leading-tight mb-8 break-keep">
                어떻게 읽고 이해하는지,<br />함께 확인해보세요
              </h3>
              <p className="text-white/60 text-lg font-medium leading-relaxed mb-12 break-keep">
                학년에 맞춰 준비한 글을 읽고 문제를 풀어봅니다. 결과와 답을 고른 이유를 함께 살펴보며 다음 학습을 계획합니다.
              </p>
              <button
                onClick={onStartTest}
                className="w-full md:w-max bg-primary text-white font-black px-12 py-6 rounded-[2rem] shadow-xl shadow-primary/30 hover:brightness-105 active:scale-95 transition-all text-2xl flex items-center justify-center gap-3"
              >
                읽기 평가 시작
                <span className="material-symbols-outlined text-3xl">rocket_launch</span>
              </button>
            </div>

            {/* Promo Card 2: 3-in-1 System */}
            <div className="grid grid-cols-1 gap-6">
              {[
                { icon: 'history_edu', color: 'text-primary', bg: 'bg-primary/5', title: '이번 평가에서 보는 것', desc: '제시된 글과 문제에 대한 실제 응답을 확인합니다. 이번에 출제하지 않은 영역은 따로 표시합니다.' },
                { icon: 'hub', color: 'text-secondary', bg: 'bg-secondary/5', title: '결과를 읽는 방법', desc: '정답·오답·미응답과 문항 해설을 살펴봅니다. 짧은 평가만으로 아이의 능력 전체를 단정하지 않습니다.' },
                { icon: 'verified_user', color: 'text-navy', bg: 'bg-navy/5', title: '상담은 원할 때', desc: '평가 결과를 먼저 확인한 뒤 궁금한 점이 있으면 상담을 신청할 수 있습니다.' },
              ].map(card => (
                <div key={card.title} className="bg-white p-10 rounded-[2.5rem] border border-gray-50 shadow-sm flex items-start gap-6 group hover:shadow-md transition-shadow">
                  <div className={`w-16 h-16 ${card.bg} rounded-[1.5rem] flex items-center justify-center ${card.color} shrink-0`}>
                    <span className="material-symbols-outlined text-3xl">{card.icon}</span>
                  </div>
                  <div>
                    <h4 className="text-navy font-black text-xl mb-2">{card.title}</h4>
                    <p className="text-gray-400 font-medium leading-relaxed break-keep">{card.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-10">
            {!isTeacherView && !showLearningRecords ? <ParentReportSummary result={user.testResult!} history={user.testHistory} /> : <div className="bg-white rounded-[3rem] p-8 md:p-12 border border-gray-100 shadow-sm space-y-5">
              <h3 className="text-2xl font-black text-navy">이번 평가에서 확인한 내용</h3>
              <p className="text-sm text-gray-500" role="status">{user.testResult?.verification === 'SERVER'
                ? '서버에 저장된 답안과 고정된 시험지로 채점한 결과입니다.'
                : '이전 방식으로 저장된 참고 기록입니다. 서버에서 답안과 채점을 검증한 결과는 아닙니다.'}</p>
              {user.testResult?.verification === 'SERVER' && user.testResult.gradeAtStart && <p className="text-sm text-gray-500">응시 당시 학년: {user.testResult.gradeAtStart}</p>}
              <p className="text-navy font-medium leading-relaxed">{expertOpinion?.overallAssessment}</p>
              <p className="text-sm text-gray-500 leading-relaxed">
                문항 수와 난도에 따라 결과가 달라질 수 있습니다. 또래 순위·전국 평균·앞으로의 점수는 제공하지 않습니다.
                글쓰기와 읽기 습관은 실제 글과 풀이 과정, 교사 관찰을 통해 따로 확인합니다.
              </p>
              {!isTeacherView && <a href="#consultation" className="inline-block text-secondary font-bold underline">결과에 대해 상담하고 싶어요</a>}
              {user?.testResult?.responseSummary ? (
                <p className="text-sm font-bold text-navy">응답 {user.testResult.responseSummary.answered}/{user.testResult.responseSummary.total}문항 · 미응답 {user.testResult.responseSummary.unanswered}문항</p>
              ) : <p className="text-sm text-gray-500">과거 결과에는 미응답 수가 따로 기록되지 않았습니다.</p>}
              {user?.testHistory && user.testHistory.length >= 2 && (
                <div className="border-t border-gray-100 pt-5">
                  <h4 className="font-black text-navy mb-3">평가 기록</h4>
                  <p className="text-sm text-gray-500 mb-3">회차마다 문항과 난도가 다를 수 있어 정답 수의 차이를 실력 향상으로 해석하지 않습니다.</p>
                  <ul className="space-y-2 text-sm text-navy">
                    {user.testHistory.map((result, i) => {
                      const record = describeAssessment(result);
                      return <li key={`${result.attemptId || result.generatedAt}-${i}`}>
                        {i + 1}회 · {new Date(result.generatedAt).toLocaleDateString('ko-KR')} · {record.correct}/{record.total}문항 정답
                      </li>;
                    })}
                  </ul>
                </div>
              )}
            </div>}

            {user.testResult?.verification === 'SERVER' && user.testResult.attemptId && user.uid && <div key={`${user.uid}-${user.testResult.attemptId}`}><ShortResponsePanel
              studentUid={user.uid} attemptId={user.testResult.attemptId}
              canSubmit={!isTeacherView && user.role === 'STUDENT'} /></div>}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
              {/* Competency Report (Existing logic reinforced with B.I style) */}
              <details open={isTeacherView || showLearningRecords} className="lg:col-span-2 bg-white rounded-[2rem] p-6 md:p-10 border border-gray-100 shadow-sm">
                <summary className="cursor-pointer text-xl font-black text-navy">전체 영역 결과와 문항 해설</summary>
                <div className="mt-8">
                <h3 className="text-2xl font-black text-navy mb-12 flex items-center gap-4">
                  <span className="material-symbols-outlined text-primary text-4xl">insights</span>
                  영역별 응답 결과
                  {user?.testHistory && user.testHistory.length > 1 && (
                    <span className="text-sm font-bold text-gray-400 ml-auto">
                      {user.testHistory.length}회차 결과
                    </span>
                  )}
                </h3>
                <div className="space-y-12">
                  {/* 평가된 역량 */}
                  {evaluatedCompetencies.map((item) => (
                    <div key={item.label} className="space-y-5">
                      <div className="flex justify-between items-end flex-wrap gap-2">
                        <div className="flex items-center gap-3">
                          <span className="text-xl font-black text-navy">{item.label}</span>
                          <span className="bg-navy/5 text-navy/60 px-3 py-1 rounded-full text-sm font-bold">
                            {item.correct}/{item.total}문항 정답
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-3xl font-black text-primary">{item.score}%</span>
                        </div>
                      </div>
                      <div className="h-7 w-full bg-gray-50 rounded-full overflow-hidden shadow-inner relative">
                        <div
                          className="h-full bg-primary rounded-full transition-all duration-[2000ms] shadow-lg relative z-10"
                          style={{ width: `${item.score}%` }}
                        ></div>
                      </div>
                      <p className="text-sm text-gray-400 font-medium">
                        이번에 출제된 {item.total}문항의 정답률입니다. 적은 문항의 결과만으로 능력 수준을 확정하지 않습니다.
                        {item.answered !== undefined && item.answered < item.total && ` 미응답 ${item.total - item.answered}문항이 포함되어 있습니다.`}
                      </p>
                    </div>
                  ))}

                  {/* 미평가 역량 */}
                  {unevaluatedCompetencies.length > 0 && (
                    <div className="border-t border-gray-100 pt-8 mt-8">
                      <p className="text-sm text-gray-400 font-bold mb-4 flex items-center gap-2">
                        <span className="material-symbols-outlined text-lg">info</span>
                        이번에 출제되지 않은 영역
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {unevaluatedCompetencies.map((item) => (
                          <span key={item.label} className="bg-gray-100 text-gray-400 px-4 py-2 rounded-full text-sm font-bold">
                            {item.label} - 미평가
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 영역별 수준 밴드 + 오답 유형 (백분율 대신 쓰는 새 리포트 본체) */}
                <LiteracyBands
                  domains={user?.testResult?.domains}
                  errorPattern={user?.testResult?.errorPattern}
                  overallBand={user?.testResult?.overallBand}
                  isProvisional={user?.testResult?.isProvisional}
                  isTeacherView={isTeacherView}
                />

                {/* 평가 요약·교사 의견·선택적 학습 기록 */}
                {expertOpinion && (
                  <div className="mt-12 pt-12 border-t border-gray-100">
                    <h4 className="text-xl font-black text-navy mb-6 flex items-center gap-3">
                      <span className="material-symbols-outlined text-secondary text-3xl">calendar_month</span>
                      {showLearningRecords ? '평가 요약과 이달의 학습 기록' : '평가 요약과 교사 기록'}
                    </h4>

                    <div className="bg-gradient-to-br from-navy/5 to-primary/5 rounded-3xl p-8 space-y-6">
                      <div>
                        <p className="text-sm text-gray-400 font-bold mb-2">📊 응답 결과 요약</p>
                        <p className="text-navy font-medium leading-relaxed whitespace-pre-wrap">{expertOpinion.overallAssessment}</p>
                      </div>

                      {/* 1. 아이가 표현한 생각 (선생님 코멘트) */}
                      <div className="bg-white rounded-2xl p-6 border border-gray-100">
                        <p className="text-sm text-gray-400 font-bold mb-2 flex items-center gap-2">
                          <span className="material-symbols-outlined text-indigo-400">forum</span>
                          교사 기록
                        </p>
                        {isTeacherView ? (
                          <div className="space-y-3">
                            <textarea
                              value={teacherNote}
                              onChange={(e) => { setTeacherNote(e.target.value); setNoteStatus('idle'); }}
                              placeholder="상담 중 학생이 이야기한 내용, 인상 깊었던 표현 등을 기록해주세요."
                              className="w-full min-h-[80px] p-3 rounded-xl border border-gray-200 text-navy text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                            <div className="flex items-center gap-3">
                              <button
                                onClick={handleSaveNote}
                                disabled={noteStatus === 'saving'}
                                className="px-4 py-2 bg-navy text-white rounded-xl text-sm font-bold hover:bg-navy/90 transition-colors disabled:opacity-50"
                              >
                                {noteStatus === 'saving' ? '저장 중...' : '저장'}
                              </button>
                              {noteStatus === 'saved' && <span className="text-xs text-primary font-bold">저장되었습니다</span>}
                            </div>
                          </div>
                        ) : (
                          <p className="text-navy font-medium leading-relaxed">
                            {teacherNote || '이번 상담에서 선생님이 기록한 내용이 아직 없어요. 다음 상담 후 채워질 예정입니다.'}
                          </p>
                        )}
                      </div>

                      {showLearningRecords && <>
                      {/* 이번 달 읽은 책 */}
                      <div className="bg-white rounded-2xl p-6 border border-gray-100">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-sm text-gray-400 font-bold flex items-center gap-2">
                            <span className="material-symbols-outlined text-primary">auto_stories</span>
                            이번 달 읽은 책
                          </p>
                          {onOpenReading && (
                            <button onClick={() => onOpenReading()} className="text-xs font-bold text-primary hover:underline">
                              독서 기록장 열기 →
                            </button>
                          )}
                        </div>
                        {monthlyReadings.length === 0 ? (
                          <p className="text-navy font-medium leading-relaxed">
                            이번 달 기록된 책이 아직 없어요. {onOpenReading ? '다 읽은 책을 기록해보세요!' : ''}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-navy font-bold">{monthlyReadings.length}권 완독</p>
                            {monthlyReadings.slice(0, 3).map(r => (
                              <div key={r.id} className="flex items-center justify-between text-sm bg-gray-50 rounded-xl px-4 py-2.5">
                                <span className="text-navy font-medium truncate">{r.bookTitle}{r.author ? <span className="text-gray-400 text-xs"> · {r.author}</span> : null}</span>
                                <span className="text-amber-400 text-xs font-bold shrink-0 ml-2">{'★'.repeat(r.rating)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 이번 달 쓴 글 */}
                      <div className="bg-white rounded-2xl p-6 border border-gray-100">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-sm text-gray-400 font-bold flex items-center gap-2">
                            <span className="material-symbols-outlined text-primary">edit_note</span>
                            이번 달 쓴 글
                          </p>
                          {onOpenWriting && (
                            <button onClick={onOpenWriting} className="text-xs font-bold text-primary hover:underline">
                              글쓰기 노트 열기 →
                            </button>
                          )}
                        </div>
                        {monthlyWritings.length === 0 ? (
                          <p className="text-navy font-medium leading-relaxed">
                            이번 달에 제출한 글이 아직 없어요. {onOpenWriting ? '글쓰기 노트에서 첫 글을 써보세요!' : ''}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-navy font-bold">{monthlyWritings.length}편 작성</p>
                            {monthlyWritings.slice(0, 3).map(w => (
                              <div key={w.id} className="flex items-center justify-between text-sm bg-gray-50 rounded-xl px-4 py-2.5">
                                <span className="text-navy font-medium truncate">{w.title} <span className="text-gray-400 text-xs">· {w.genre}</span></span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ml-2 ${w.status === 'TEACHER_CONFIRMED' ? 'bg-primary/10 text-primary' : 'bg-indigo-50 text-indigo-500'}`}>
                                  {w.status === 'TEACHER_CONFIRMED' ? '교사 확인' : w.status === 'AI_REVIEWED' ? 'AI 초안 · 교사 미확인' : '제출 · 검토 대기'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="bg-white rounded-2xl p-6 border border-gray-100">
                        <p className="text-sm text-gray-400 font-bold mb-2">교사가 확인한 글쓰기 피드백</p>
                        {monthlyWritings.filter(w => w.status === 'TEACHER_CONFIRMED' && w.teacherComment).length > 0 ? (
                          <ul className="space-y-3 text-navy text-sm leading-relaxed">
                            {monthlyWritings.filter(w => w.status === 'TEACHER_CONFIRMED' && w.teacherComment).slice(0, 3).map(w => (
                              <li key={w.id}><strong>{w.title}</strong><p className="whitespace-pre-wrap">{w.teacherComment}</p></li>
                            ))}
                          </ul>
                        ) : <p className="text-navy text-sm">교사가 확인한 글쓰기 피드백이 아직 없습니다. 선택형 읽기 평가로 글쓰기의 변화를 판단하지 않습니다.</p>}
                      </div>

                      {/* 3. 가정에서 도와줄 한 가지 */}
                      </>}
                      <div className="bg-white rounded-2xl p-6 border border-gray-100">
                        <p className="text-sm text-gray-400 font-bold mb-2 flex items-center gap-2">
                          <span className="material-symbols-outlined text-yellow-500">home</span>
                          가정에서 도와줄 한 가지
                        </p>
                        <p className="text-navy font-medium leading-relaxed">{expertOpinion.recommendation}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4·5. 추천 도서 & 다음 달 목표 (Prescription) */}
                {isTeacherView && user?.testResult?.prescription && (
                  <div ref={bookSectionRef} className="mt-12 pt-12 border-t border-gray-100">
                    <h4 className="text-xl font-black text-navy mb-6 flex items-center gap-3">
                      <span className="material-symbols-outlined text-green-500 text-3xl">medication</span>
                      과거 AI 추천 초안 · 교사 검토 필요
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* 추천 도서 */}
                      <div className="bg-green-50/50 rounded-3xl p-8 border border-green-100">
                        <p className="text-sm text-green-600 font-bold mb-4 flex items-center gap-2">
                          <span className="material-symbols-outlined">auto_stories</span>
                          이번 달 추천 도서
                        </p>
                        <div className="space-y-4">
                          {user.testResult.prescription.recommendedBooks.map((book, idx) => (
                            <div key={idx} className="bg-white p-4 rounded-2xl border border-green-100 shadow-sm">
                              <p className="text-navy font-black text-lg mb-1">{book.title}</p>
                              <p className="text-gray-400 text-xs font-bold mb-2">{book.author}</p>
                              <p className="text-gray-500 text-sm leading-snug">{book.reason}</p>
                              {onOpenReading && !isTeacherView && (
                                <button
                                  onClick={() => onOpenReading({ bookTitle: book.title, author: book.author })}
                                  className="mt-3 text-xs font-bold text-green-600 bg-green-50 hover:bg-green-100 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
                                >
                                  <span className="material-symbols-outlined text-sm">check_circle</span>
                                  다 읽었어요! 기록하기
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* 다음 달 목표 */}
                      <div className="bg-blue-50/50 rounded-3xl p-8 border border-blue-100 flex flex-col">
                        <p className="text-sm text-blue-600 font-bold mb-4 flex items-center gap-2">
                          <span className="material-symbols-outlined">flag</span>
                          다음 달 수업 목표
                        </p>
                        <div className="bg-white p-6 rounded-2xl border border-blue-100 shadow-sm flex-1 flex flex-col justify-center text-center">
                          <span className="material-symbols-outlined text-blue-400 text-5xl mb-4 mx-auto">task_alt</span>
                          <h5 className="text-navy font-black text-xl mb-3">{user.testResult.prescription.mission.title}</h5>
                          <p className="text-gray-500 font-medium leading-relaxed">
                            {user.testResult.prescription.mission.description}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 오답 복습 섹션 */}
                {wrongAnswers.length > 0 && (
                  <div className="mt-12 pt-12 border-t border-gray-100">
                    <div className="flex items-center justify-between mb-6">
                      <h4 className="text-xl font-black text-navy flex items-center gap-3">
                        <span className="material-symbols-outlined text-red-400 text-3xl">rate_review</span>
                        {retryMode ? '다시 풀기' : '오답·미응답 해설'} ({wrongAnswers.length}문항)
                      </h4>
                      <div className="flex items-center gap-2">
                        {retryMode && (
                          <span className="text-sm font-bold text-primary">
                            {retryCorrectCount}/{wrongAnswers.length} 정답
                          </span>
                        )}
                        <button
                          onClick={() => { setRetryMode(!retryMode); resetRetry(); }}
                          className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-1.5 ${
                            retryMode
                              ? 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                              : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100'
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm">{retryMode ? 'visibility' : 'refresh'}</span>
                          {retryMode ? '해설 보기' : '다시 풀기'}
                        </button>
                      </div>
                    </div>

                    {/* 다시 풀기 완료 결과 */}
                    {retryMode && retryComplete && (
                      <div className={`mb-6 p-5 rounded-2xl border-2 ${
                        retryCorrectCount === wrongAnswers.length
                          ? 'bg-primary/5 border-primary/30'
                          : 'bg-amber-50 border-amber-200'
                      }`}>
                        <p className="text-lg font-black text-navy">
                          {retryCorrectCount === wrongAnswers.length
                            ? '모든 오답을 정복했어요!'
                            : `${wrongAnswers.length}문항 중 ${retryCorrectCount}문항 정답!`}
                        </p>
                        <p className="text-sm text-gray-500 mt-1">
                          {retryCorrectCount === wrongAnswers.length
                            ? '이번 복습에서 모든 문제에 정답을 골랐습니다.'
                            : '아래에서 틀린 문항의 해설을 확인하고 다시 도전해 보세요.'}
                        </p>
                        {retryCorrectCount < wrongAnswers.length && (
                          <button
                            onClick={resetRetry}
                            className="mt-3 px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors"
                          >
                            한 번 더 도전하기
                          </button>
                        )}
                      </div>
                    )}

                    <div className="space-y-4">
                      {wrongAnswers.map((wrong, idx) => {
                        const isRevealed = retryRevealed.has(wrong.questionId);
                        const retryAnswer = retryAnswers[wrong.questionId];
                        const isRetryCorrect = retryAnswer === wrong.correctAnswer;

                        return retryMode ? (
                          /* 다시 풀기 모드 */
                          <div key={wrong.questionId} className={`rounded-2xl border overflow-hidden transition-all ${
                            isRevealed
                              ? isRetryCorrect ? 'bg-primary/5 border-primary/30' : 'bg-red-50/50 border-red-200'
                              : 'bg-white border-gray-200'
                          }`}>
                            <div className="p-5">
                              <div className="flex items-start gap-4 mb-4">
                                <span className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-sm shrink-0 ${
                                  isRevealed
                                    ? isRetryCorrect ? 'bg-primary text-white' : 'bg-red-400 text-white'
                                    : 'bg-gray-100 text-gray-500'
                                }`}>
                                  {idx + 1}
                                </span>
                                <div className="flex-1">
                                  <span className="text-xs font-bold text-gray-400 mb-1 block">{wrong.category}</span>
                                  <p className="text-navy font-bold text-sm">{wrong.question}</p>
                                </div>
                              </div>
                              <div className="space-y-2 pl-0 md:pl-12">
                                {wrong.options.map((opt, optIdx) => {
                                  const optNum = optIdx + 1;
                                  const isSelected = retryAnswer === optNum;
                                  const showCorrect = isRevealed && optNum === wrong.correctAnswer;
                                  const showWrong = isRevealed && isSelected && !isRetryCorrect;
                                  return (
                                    <button
                                      key={optIdx}
                                      onClick={() => handleRetryAnswer(wrong.questionId, optNum)}
                                      disabled={isRevealed}
                                      className={`w-full text-left p-3 rounded-xl text-sm font-medium flex items-center gap-2 transition-all ${
                                        showCorrect
                                          ? 'bg-primary/10 text-primary border-2 border-primary'
                                          : showWrong
                                            ? 'bg-red-100 text-red-500 border-2 border-red-300'
                                            : isSelected
                                              ? 'bg-indigo-50 text-indigo-700 ring-2 ring-indigo-200'
                                              : 'bg-gray-50 text-gray-600 hover:bg-gray-100 disabled:hover:bg-gray-50'
                                      }`}
                                    >
                                      <span className={`w-6 h-6 rounded-full text-xs flex items-center justify-center font-black ${
                                        showCorrect ? 'bg-primary text-white'
                                          : showWrong ? 'bg-red-400 text-white'
                                          : isSelected ? 'bg-indigo-500 text-white'
                                          : 'bg-gray-200 text-gray-500'
                                      }`}>{optNum}</span>
                                      {opt}
                                      {showCorrect && <span className="material-symbols-outlined text-primary text-lg ml-auto">check_circle</span>}
                                      {showWrong && <span className="material-symbols-outlined text-red-400 text-lg ml-auto">cancel</span>}
                                    </button>
                                  );
                                })}
                              </div>
                              {/* 확인 버튼 또는 해설 */}
                              {retryAnswer && !isRevealed && (
                                <div className="mt-4 pl-0 md:pl-12">
                                  <button
                                    onClick={() => handleReveal(wrong.questionId)}
                                    className="px-5 py-2.5 bg-navy text-white rounded-xl text-sm font-bold hover:bg-navy/90 transition-colors"
                                  >
                                    정답 확인
                                  </button>
                                </div>
                              )}
                              {isRevealed && (
                                <div className="mt-4 pl-0 md:pl-12 bg-white rounded-xl p-4 border border-gray-100">
                                  <p className="text-xs text-gray-400 font-bold mb-1 flex items-center gap-1">
                                    <span className="material-symbols-outlined text-sm">lightbulb</span>
                                    해설
                                  </p>
                                  <p className="text-navy text-sm font-medium leading-relaxed">{wrong.rationale}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          /* 기존 해설 모드 */
                          <details key={wrong.questionId} className="bg-red-50/50 rounded-2xl border border-red-100 overflow-hidden group">
                            <summary className="p-5 cursor-pointer flex items-center gap-4 hover:bg-red-50 transition-colors list-none">
                              <span className="w-8 h-8 bg-red-100 text-red-500 rounded-lg flex items-center justify-center font-black text-sm shrink-0">
                                {idx + 1}
                              </span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-xs text-red-400 font-bold">{wrong.category}</span>
                                  {wrong.userAnswer === 0 && <span className="text-xs font-bold text-gray-500">미응답</span>}
                                  {'passageTitle' in wrong && (
                                    <span className="text-xs text-gray-400 font-medium">
                                      · {(wrong as any).passageTitle}
                                    </span>
                                  )}
                                </div>
                                <p className="text-navy font-bold text-sm truncate">{wrong.question}</p>
                              </div>
                              <span className="material-symbols-outlined text-gray-400 group-open:rotate-180 transition-transform">expand_more</span>
                            </summary>
                            <div className="p-5 pt-0 space-y-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {wrong.options.map((opt, optIdx) => {
                                  const optNum = optIdx + 1;
                                  return (
                                    <div
                                      key={optIdx}
                                      className={`p-3 rounded-xl text-sm font-medium flex items-center gap-2 ${optNum === wrong.correctAnswer
                                        ? 'bg-primary/10 text-primary border-2 border-primary'
                                        : optNum === wrong.userAnswer
                                          ? 'bg-red-100 text-red-500 border-2 border-red-300 line-through'
                                          : 'bg-gray-50 text-gray-400'
                                      }`}
                                    >
                                      <span className={`w-6 h-6 rounded-full text-xs flex items-center justify-center font-black ${optNum === wrong.correctAnswer
                                        ? 'bg-primary text-white'
                                        : optNum === wrong.userAnswer
                                          ? 'bg-red-400 text-white'
                                          : 'bg-gray-200 text-gray-500'
                                      }`}>
                                        {optNum}
                                      </span>
                                      {opt}
                                      {optNum === wrong.correctAnswer && (
                                        <span className="material-symbols-outlined text-primary text-lg ml-auto">check_circle</span>
                                      )}
                                      {optNum === wrong.userAnswer && optNum !== wrong.correctAnswer && (
                                        <span className="material-symbols-outlined text-red-400 text-lg ml-auto">cancel</span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="bg-white rounded-xl p-4 border border-gray-100">
                                <p className="text-xs text-gray-400 font-bold mb-1 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-sm">lightbulb</span>
                                  해설
                                </p>
                                <p className="text-navy text-sm font-medium leading-relaxed">{wrong.rationale}</p>
                              </div>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  </div>
                )}
                </div>
              </details>

              {/* Call to Action */}
              <div className="flex flex-col gap-8">
                {!isTeacherView && user?.role === 'STUDENT' && <div key={user.uid}><ConsultationPanel user={user} /></div>}

                <div className="bg-white p-10 rounded-[3rem] border border-gray-100 shadow-sm text-center">
                  <img
                    src={LOGO_URL}
                    className="h-20 mx-auto mb-6 object-contain grayscale opacity-20"
                    alt="logo"
                  />
                  <p className="text-gray-400 text-sm font-bold">가치in은 모든 학생이 성과와 사람됨을<br />함께 Gain하는 교육 생태계를 지향합니다.</p>
                </div>
              </div>
            </div>

          </div>
        )}
      </main>

      {!isTeacherView && <nav aria-label="모바일 메뉴" className="md:hidden flex flex-wrap justify-center gap-3 p-5 border-t bg-white">
        <button onClick={onStartTest} className="font-bold text-primary">읽기 평가</button>
        {onOpenLearning && user?.consentScope !== 'DIAGNOSTIC_V1' && <button onClick={onOpenLearning} className="font-bold text-navy">{showLearningRecords ? '평가 결과' : '기존 학습 기록'}</button>}
        {showLearningRecords && onOpenWriting && <button onClick={onOpenWriting} className="font-bold text-navy">글쓰기 노트</button>}
        {showLearningRecords && onOpenReading && <button onClick={() => onOpenReading()} className="font-bold text-navy">독서 기록장</button>}
        <button onClick={onLogout} className="font-bold text-gray-500">로그아웃</button>
      </nav>}
    </div>
  );
};

export default ReportView;


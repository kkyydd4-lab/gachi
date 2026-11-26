
import React, { useEffect } from 'react';
import { Routes, Route, useNavigate, Navigate, useLocation } from 'react-router-dom';
import LoginView from '@/components/LoginView';
import SignupView from '@/components/SignupView';
import ParentEntryView from '@/components/ParentEntryView';
import ParentSignupView from '@/components/ParentSignupView';
import ReportView from '@/components/ReportView';
import DiagnosticView from '@/components/DiagnosticView';
import AdminView from '@/components/AdminView';
import TeacherDashboard from '@/components/TeacherDashboard';
import WritingView from '@/components/WritingView';
import ReadingLogView from '@/components/ReadingLogView';
import PrintView from '@/components/print/PrintView';
import TeacherApprovalView from '@/components/TeacherApprovalView';
import { isApprovedTeacher } from '@/utils/accessControl';
import { UserAccount } from '@/types';
import { AuthService } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';

const App: React.FC = () => {
  const { user: currentUser, isLoading, login, logout, initAuth, updateUser } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  const handleLogin = (user: UserAccount, startDiagnostic = new URLSearchParams(location.search).get('next') === 'diagnostic') => {
    login(user);

    // 역할별 라우팅
    if (user.role === 'TEACHER') {
      navigate('/teacher');
    } else if (user.role === 'ADMIN') {
      navigate('/admin');
    } else {
      navigate(startDiagnostic ? '/diagnostic' : '/report');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // 서버 제출이 이미 점수를 확정·저장한다. 여기서는 보호된 결과로 프로필을 새로 읽는다.
  const persistTestResult = async (result: NonNullable<UserAccount['testResult']>): Promise<boolean> => {
    if (!currentUser) return false;

    try {
      const savedUser = await AuthService.getUserByUid(currentUser.uid!);
      if (AuthService.getCurrentUser()?.uid !== currentUser.uid) return false;
      if (!savedUser || !savedUser.testHistory?.some(item => item.attemptId === result.attemptId && item.verification === 'SERVER')) return false;
      updateUser(savedUser);
      return true;
    } catch (e) {
      console.error('Test result persist failed:', e);
      return false;
    }
  };

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">로그인 상태를 확인하고 있습니다.</div>;
  }

  // 대기·반려·기존 미승인 교사는 어떤 경로로 들어와도 승인 안내만 볼 수 있다.
  if (currentUser?.role === 'TEACHER' && !isApprovedTeacher(currentUser)) {
    return <TeacherApprovalView user={currentUser} onLogout={handleLogout} onRefresh={updateUser} />;
  }

  return (
    <div className="min-h-screen bg-background-light flex flex-col font-display">
      <Routes>
        <Route path="/" element={!currentUser ? <ParentEntryView /> : <Navigate to={currentUser.role === 'ADMIN' ? '/admin' : currentUser.role === 'TEACHER' ? '/teacher' : '/report'} replace />} />
        <Route path="/login" element={!currentUser ? <LoginView onLogin={handleLogin} onGoSignup={() => navigate('/signup?next=diagnostic')} /> : <Navigate to={currentUser.role === 'STUDENT' && new URLSearchParams(location.search).get('next') === 'diagnostic' ? '/diagnostic' : '/'} replace />} />
        <Route path="/signup" element={!currentUser ? <ParentSignupView onLogin={user => handleLogin(user, true)} /> : <Navigate to={currentUser.role === 'STUDENT' ? '/diagnostic' : '/'} replace />} />
        <Route path="/staff/login" element={!currentUser ? <LoginView staff onLogin={handleLogin} onGoSignup={() => navigate('/staff/signup')} /> : <Navigate to="/" replace />} />
        <Route path="/staff/signup" element={!currentUser ? <SignupView onBack={() => navigate('/staff/login')} /> : <Navigate to="/" replace />} />

        <Route path="/diagnostic" element={currentUser ? <DiagnosticView user={currentUser} onSaveResult={persistTestResult} onExit={() => navigate('/report')} onCancel={() => navigate('/report')} /> : <Navigate to="/login" />} />

        <Route path="/report" element={currentUser ? <ReportView user={currentUser} currentView="REPORT" setView={(view: any) => navigate(view === 'DIAGNOSTIC' ? '/diagnostic' : '/report')} onLogout={handleLogout} onStartTest={() => navigate('/diagnostic')} onOpenLearning={() => navigate('/learning')} /> : <Navigate to="/login" />} />
        <Route path="/learning" element={currentUser?.consentScope === 'DIAGNOSTIC_V1' ? <Navigate to="/report" replace /> : currentUser ? <ReportView user={currentUser} currentView="REPORT" setView={() => navigate('/report')} showLearningRecords onLogout={handleLogout} onStartTest={() => navigate('/diagnostic')} onOpenLearning={() => navigate('/report')} onOpenWriting={() => navigate('/writing')} onOpenReading={(book) => navigate('/reading', { state: book })} /> : <Navigate to="/login" />} />

        <Route path="/writing" element={currentUser?.consentScope === 'DIAGNOSTIC_V1' ? <Navigate to="/report" replace /> : currentUser ? <WritingView user={currentUser} onBack={() => navigate('/learning')} /> : <Navigate to="/login" />} />

        <Route path="/reading" element={currentUser?.consentScope === 'DIAGNOSTIC_V1' ? <Navigate to="/report" replace /> : currentUser ? <ReadingLogView user={currentUser} onBack={() => navigate('/learning')} /> : <Navigate to="/login" />} />

        <Route path="/career" element={<Navigate to={currentUser ? '/report' : '/login'} replace />} />

        <Route path="/admin" element={currentUser && currentUser.role === 'ADMIN' ? <AdminView onBack={handleLogout} adminName={currentUser.name} /> : <Navigate to={currentUser ? "/" : "/login"} />} />

        <Route path="/teacher" element={isApprovedTeacher(currentUser) ? <TeacherDashboard user={currentUser!} onLogout={handleLogout} /> : <Navigate to={currentUser ? "/" : "/login"} />} />

        {/* 레이아웃 확인용 샘플 — 실제 학생 데이터가 없으므로 로그인 없이 열람 가능 */}
        <Route path="/print/sample" element={<PrintView sessionIdProp="sample" />} />

        {/* 평가지 인쇄 (관리자·교사 전용) */}
        <Route
          path="/print/:sessionId"
          element={
            currentUser && (currentUser.role === 'ADMIN' || isApprovedTeacher(currentUser))
              ? <PrintView />
              : <Navigate to={currentUser ? "/" : "/login"} />
          }
        />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </div>
  );
};

export default App;

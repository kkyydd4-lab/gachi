// Firebase 기반 API 서비스
import { UserAccount, Asset, AdminConfig, GradeGroupType, TestSession, Academy, GradeCurriculumConfig, LearningSession, LearningSessionStatus, ConsultationRequest, OperationManual, TeacherQualityCheck, Writing, WritingAiReview, WritingConfirmation, ReadingLog } from '../types';
import { auth, db } from './firebase';
import { ConsultationApi } from './consultations';
import { withoutUndefined } from '../utils/firestoreData';
import { applyAssessmentResults } from '../utils/assessmentResults';
import { isApproved } from '../utils/assessmentDelivery';
import { applyTeacherApproval, applyWritingConfirmation, buildSignupProfile, normalizeAcademyCode, isValidAcademyCode } from '../utils/accessControl';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  deleteUser,
  User as FirebaseUser
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  runTransaction,
  serverTimestamp,
  writeBatch,
  onSnapshot
} from 'firebase/firestore';

// --- 컬렉션 참조 ---
const USERS_COLLECTION = 'users';
const ASSETS_COLLECTION = 'assets';
const CONFIG_COLLECTION = 'config';
const CONFIG_DOC_ID = 'main';
const CURRICULUM_COLLECTION = 'curriculum_configs';
const SESSIONS_COLLECTION = 'test_sessions';
const ACADEMIES_COLLECTION = 'academies';
const LEARNING_SESSIONS_COLLECTION = 'learning_sessions';
const TEACHER_APPROVALS_COLLECTION = 'teacher_approvals';
const ACADEMY_JOIN_CODES_COLLECTION = 'academy_join_codes';
const WRITING_CONFIRMATIONS_COLLECTION = 'writing_confirmations';
const ASSESSMENT_RESULTS_COLLECTION = 'assessment_results';
let signupInProgress = false;

// --- 헬퍼 함수 ---
// 이메일 형식으로 변환 (Firebase Auth는 이메일 형식 필요)
const toEmail = (userId: string): string => {
  if (userId.includes('@')) return userId;
  return `${userId}@gachi.in`;
};

// --- Auth Service (회원 관리) ---
export const AuthService = {
  isSignupInProgress: () => signupInProgress,
  // 현재 로그인된 사용자 가져오기
  getCurrentUser(): FirebaseUser | null {
    return auth.currentUser;
  },

  // 인증 상태 변경 감지
  onAuthStateChanged(callback: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, callback);
  },

  async login(id: string, password: string): Promise<UserAccount | null> {
    try {
      const normalizedId = id.trim().toLowerCase();

      // 관리자도 일반 사용자와 동일하게 Firebase Auth로 로그인한다.
      // 관리자 권한은 해당 계정의 Firestore users 문서 role='ADMIN'으로 결정되며,
      // 이 값은 Firebase Console에서 최초 1회만 설정한다(앱에서는 role 변경 불가 — 규칙이 차단).
      // (이전의 VITE_ADMIN_ID/PW 방식은 자격증명이 번들에 노출되고, 로그인 시 계정을
      //  즉석 생성하며, 보안 규칙과도 충돌하여 제거함.)
      const email = toEmail(normalizedId);

      const userCredential = await signInWithEmailAndPassword(auth, email, password);

      // Firestore에서 사용자 프로필 가져오기
      const profile = await AuthService.getUserByUid(userCredential.user.uid);
      if (profile) return profile;

      // Auth 인증은 통과했지만 프로필 문서가 없는 상태(가입이 중간에 끊긴 계정).
      // 로그인된 채로 두면 이후 모든 요청이 권한 오류가 되므로 즉시 세션을 정리하고
      // 사용자가 상황을 알 수 있는 메시지를 준다.
      await signOut(auth).catch(() => { });
      throw new Error('가입이 완료되지 않은 계정입니다. 관리자에게 문의해주세요.');
    } catch (error: any) {
      // 위에서 우리가 직접 던진 메시지는 그대로 전달 (Firebase 에러 코드가 없음)
      if (!error?.code) throw error;

      console.error('Login error:', error);

      // 에러 메시지 한국어로 변환
      if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        throw new Error('아이디 또는 비밀번호가 일치하지 않습니다.');
      }
      if (error.code === 'auth/invalid-email') {
        throw new Error('올바른 아이디 형식이 아닙니다.');
      }
      if (error.code === 'auth/too-many-requests') {
        throw new Error('로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.');
      }

      throw new Error('로그인 중 오류가 발생했습니다.');
    }
  },

  async signup(user: UserAccount): Promise<boolean> {
    try {
      signupInProgress = true;
      const userData = buildSignupProfile(user);
      const email = toEmail(userData.id);

      // Firebase Auth에 사용자 생성
      const userCredential = await createUserWithEmailAndPassword(auth, email, user.password);

      // Firestore에 사용자 프로필 저장 (비밀번호 제외)

      try {
        await setDoc(doc(db, USERS_COLLECTION, userCredential.user.uid), userData);
      } catch (profileError) {
        // 프로필 저장에 실패하면 Auth 계정만 남아 "로그인도 재가입도 불가능한" 상태가 된다.
        // 방금 만든 계정을 되돌려서 같은 아이디로 다시 가입할 수 있게 한다.
        console.error('Signup profile write failed, rolling back auth account:', profileError);
        await deleteUser(userCredential.user).catch((rollbackError) => {
          console.error('Auth account rollback failed:', rollbackError);
        });
        throw new Error('회원 정보 저장에 실패했습니다. 잠시 후 다시 시도해주세요.');
      }

      // 가입 후 로그아웃 (로그인 페이지로 돌아가도록)
      await signOut(auth);

      return true;
    } catch (error: any) {
      // 위에서 우리가 직접 던진 메시지는 그대로 전달
      if (!error?.code) throw error;

      console.error('Signup error:', error);

      if (error.code === 'auth/email-already-in-use') {
        throw new Error('이미 존재하는 아이디입니다.');
      }
      if (error.code === 'auth/weak-password') {
        throw new Error('비밀번호는 6자 이상이어야 합니다.');
      }
      if (error.code === 'auth/invalid-email') {
        throw new Error('올바른 아이디 형식이 아닙니다.');
      }

      return false;
    } finally {
      signupInProgress = false;
    }
  },

  async logout(): Promise<void> {
    await signOut(auth);
  },

  async updateUserResult(user: UserAccount): Promise<UserAccount> {
    // 과거 호출부가 남더라도 브라우저가 계산한 점수는 저장하지 않는다.
    throw new Error('결과는 평가 서버에서만 확정할 수 있습니다.');
  },

  // 단일 사용자 조회 (uid로)
  async getUserByUid(uid: string): Promise<UserAccount | null> {
    try {
      const userDoc = await getDoc(doc(db, USERS_COLLECTION, uid));
      if (userDoc.exists()) {
        const user = { ...userDoc.data(), uid: userDoc.id } as UserAccount;
        if (user.role === 'STUDENT') {
          const results = await getDocs(query(collection(db, ASSESSMENT_RESULTS_COLLECTION), where('userId', '==', uid)));
          return applyAssessmentResults(user, results.docs.map(d => d.data() as { result: NonNullable<UserAccount['testResult']> }));
        }
        if (user.role !== 'TEACHER') return user;
        const approval = await getDoc(doc(db, TEACHER_APPROVALS_COLLECTION, uid));
        return applyTeacherApproval(user, approval.exists() ? approval.data() : null);
      }
      return null;
    } catch (error) {
      console.error('Get user by uid error:', error);
      return null;
    }
  },

  // 승인 취소·소속 변경이 진행 중인 화면에도 반영되도록 본인 권한 기록을 구독한다.
  watchUserAccess(uid: string, onChange: (user: UserAccount | null) => void, onError: (error: Error) => void): () => void {
    let active = true;
    let profile: UserAccount | null | undefined;
    let approval: { active?: boolean; academyId?: string } | null | undefined;
    let results: { result: NonNullable<UserAccount['testResult']> }[] | undefined;
    const notify = () => {
      if (active && profile !== undefined && approval !== undefined && results !== undefined) {
        onChange(profile ? applyTeacherApproval(profile.role === 'STUDENT' ? applyAssessmentResults(profile, results) : profile, approval) : null);
      }
    };
    const stopProfile = onSnapshot(doc(db, USERS_COLLECTION, uid), snapshot => {
      profile = snapshot.exists() ? { ...snapshot.data(), uid } as UserAccount : null;
      notify();
    }, onError);
    const stopApproval = onSnapshot(doc(db, TEACHER_APPROVALS_COLLECTION, uid), snapshot => {
      approval = snapshot.exists() ? snapshot.data() : null;
      notify();
    }, onError);
    const stopResults = onSnapshot(query(collection(db, ASSESSMENT_RESULTS_COLLECTION), where('userId', '==', uid)), snapshot => {
      results = snapshot.docs.map(d => d.data() as { result: NonNullable<UserAccount['testResult']> });
      notify();
    }, onError);
    return () => { active = false; stopProfile(); stopApproval(); stopResults(); };
  },

  // 관리자용: 모든 사용자 가져오기 (전체 학원 대상 — ADMIN 전용)
  async getAllUsers(): Promise<UserAccount[]> {
    try {
      const [querySnapshot, approvalSnapshot, resultSnapshot] = await Promise.all([
        getDocs(collection(db, USERS_COLLECTION)), getDocs(collection(db, TEACHER_APPROVALS_COLLECTION)), getDocs(collection(db, ASSESSMENT_RESULTS_COLLECTION)),
      ]);
      const approvals = new Map(approvalSnapshot.docs.map(d => [d.id, d.data()]));
      const users: UserAccount[] = [];

      querySnapshot.forEach((doc) => {
        const userData = doc.data() as UserAccount;
        // Firestore Document ID를 uid 필드에 매핑
        const profile = { ...userData, uid: doc.id };
        const verified = resultSnapshot.docs.filter(d => d.data().userId === doc.id).map(d => d.data() as { result: NonNullable<UserAccount['testResult']> });
        users.push(applyTeacherApproval(userData.role === 'STUDENT' ? applyAssessmentResults(profile, verified) : profile, approvals.get(doc.id) || null));
      });

      return users;
    } catch (error) {
      console.error('Get all users error:', error);
      return [];
    }
  },

  // 선생님용: 소속 학원의 사용자만 서버 사이드 필터링으로 조회
  // (전체 컬렉션을 내려받아 클라이언트에서 필터링하던 방식은 타 학원 학생 정보 유출 위험이 있어 대체됨)
  async getUsersByAcademy(academyId: string, role?: UserAccount['role']): Promise<UserAccount[]> {
    try {
      const clauses = [where('academyId', '==', academyId)];
      if (role) clauses.push(where('role', '==', role));

      const q = query(collection(db, USERS_COLLECTION), ...clauses);
      const querySnapshot = await getDocs(q);

      if (role === 'STUDENT') {
        const resultSnapshot = await getDocs(query(collection(db, ASSESSMENT_RESULTS_COLLECTION), where('academyId', '==', academyId)));
        return querySnapshot.docs.map(doc => applyAssessmentResults({ ...doc.data(), uid: doc.id } as UserAccount,
          resultSnapshot.docs.filter(d => d.data().userId === doc.id).map(d => d.data() as { result: NonNullable<UserAccount['testResult']> })));
      }
      if (role !== 'TEACHER') return querySnapshot.docs.map(doc => ({ ...doc.data(), uid: doc.id } as UserAccount));
      const approvalSnapshot = await getDocs(query(collection(db, TEACHER_APPROVALS_COLLECTION), where('academyId', '==', academyId)));
      const approvals = new Map(approvalSnapshot.docs.map(d => [d.id, d.data()]));
      return querySnapshot.docs.map(doc => applyTeacherApproval({ ...doc.data(), uid: doc.id } as UserAccount, approvals.get(doc.id) || null));
    } catch (error) {
      console.error('Get users by academy error:', error);
      return [];
    }
  },

  // 관리자용: 사용자 정보 수정
  async updateUser(user: UserAccount): Promise<boolean> {
    try {
      if (!user.uid) throw new Error('User UID is missing');

      const actorUid = auth.currentUser?.uid;
      if (!actorUid) throw new Error('로그인이 필요합니다.');
      const actor = await getDoc(doc(db, USERS_COLLECTION, actorUid));
      if (!actor.exists() || actor.data().role !== 'ADMIN') throw new Error('본부 관리자만 수정할 수 있습니다.');
      const fields = ['name', 'school', 'grade', 'phone', 'parentPhone', 'role', 'academyId', 'assignedTeacherId', 'program'] as const;
      const patch = withoutUndefined(Object.fromEntries(fields.filter(key => user[key] !== undefined).map(key => [key, user[key]])));
      const approved = user.role === 'TEACHER' && user.teacherApproval === 'APPROVED';
      if (approved && !user.academyId) throw new Error('승인할 소속 지점을 선택해주세요.');
      await runTransaction(db, async transaction => {
        const ref = doc(db, USERS_COLLECTION, user.uid!);
        const existing = await transaction.get(ref);
        if (!existing.exists()) throw new Error('사용자를 찾을 수 없습니다.');
        if (approved) {
          const academy = await transaction.get(doc(db, ACADEMIES_COLLECTION, user.academyId!));
          if (!academy.exists()) throw new Error('등록된 지점을 선택해주세요.');
        }
        transaction.update(ref, { ...patch, isAcademyAdmin: approved && user.isAcademyAdmin === true,
          ...(user.role === 'TEACHER' ? { teacherApproval: user.teacherApproval || 'PENDING' } : {}) });
        const approvalRef = doc(db, TEACHER_APPROVALS_COLLECTION, user.uid!);
        if (approved) transaction.set(approvalRef, { academyId: user.academyId, active: true, approvedBy: actorUid, approvedAt: serverTimestamp() });
        else transaction.delete(approvalRef);
      });
      return true;
    } catch (error) {
      console.error('Update user error:', error);
      return false;
    }
  },


  // 선생님용: 학생의 월간 리포트에 표시될 코멘트 저장 (상담 모드에서 작성)
  async updateTestResultNote(studentUid: string, note: string): Promise<boolean> {
    try {
      await updateDoc(doc(db, USERS_COLLECTION, studentUid), {
        'testResult.teacherNote': note
      });
      return true;
    } catch (error) {
      console.error('Update test result note error:', error);
      return false;
    }
  },

  // 관리자용: 사용자 삭제
  async deleteUser(uid: string): Promise<boolean> {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, USERS_COLLECTION, uid));
      batch.delete(doc(db, TEACHER_APPROVALS_COLLECTION, uid));
      await batch.commit();
      return true;
    } catch (error) {
      console.error('Delete user error:', error);
      return false;
    }
  }
};

// --- Asset Service (지문/문항 관리) ---
export const AssetService = {
  async getAllAssets(): Promise<Asset[]> {
    try {
      const querySnapshot = await getDocs(collection(db, ASSETS_COLLECTION));
      const assets: Asset[] = [];

      querySnapshot.forEach((doc) => {
        assets.push({ ...doc.data(), assetId: doc.id } as Asset);
      });

      return assets;
    } catch (error) {
      console.error('Get all assets error:', error);
      return [];
    }
  },

  async getAssetsByGrade(gradeGroup: GradeGroupType): Promise<Asset[]> {
    try {
      const q = query(
        collection(db, ASSETS_COLLECTION),
        where('gradeGroup', '==', gradeGroup)
      );
      const querySnapshot = await getDocs(q);
      const assets: Asset[] = [];

      querySnapshot.forEach((doc) => {
        assets.push({ ...doc.data(), assetId: doc.id } as Asset);
      });

      return assets;
    } catch (error) {
      console.error('Get assets by grade error:', error);
      return [];
    }
  },

  async getApprovedAssets(gradeGroup: GradeGroupType): Promise<Asset[]> {
    try {
      // 검토자가 명시적으로 승인한 자료만 제공한다.
      const q = query(
        collection(db, ASSETS_COLLECTION),
        where('gradeGroup', '==', gradeGroup)
      );
      const querySnapshot = await getDocs(q);
      const assets: Asset[] = [];

      querySnapshot.forEach((doc) => {
        const data = doc.data();
        if (isApproved(data)) {
          assets.push({ ...data, assetId: doc.id } as Asset);
        }
      });

      return assets;
    } catch (error) {
      console.error('Get approved assets error:', error);
      return [];
    }
  },

  // 단건 조회 (인쇄용 — 차시에 속한 지문만 골라 가져올 때 사용)
  async getAssetById(assetId: string): Promise<Asset | null> {
    try {
      const snap = await getDoc(doc(db, ASSETS_COLLECTION, assetId));
      return snap.exists() ? ({ ...snap.data(), assetId: snap.id } as Asset) : null;
    } catch (error) {
      console.error('Get asset by id error:', error);
      return null;
    }
  },

  async createAsset(asset: Asset): Promise<void> {
    try {
      const assetRef = doc(db, ASSETS_COLLECTION, asset.assetId);
      await setDoc(assetRef, asset);
    } catch (error) {
      console.error('Create asset error:', error);
      throw new Error('자산 생성 중 오류가 발생했습니다.');
    }
  },

  async updateAsset(asset: Asset): Promise<void> {
    try {
      const assetRef = doc(db, ASSETS_COLLECTION, asset.assetId);
      await setDoc(assetRef, asset, { merge: true });
    } catch (error) {
      console.error('Update asset error:', error);
      throw new Error('자산 업데이트 중 오류가 발생했습니다.');
    }
  },

  async updateAssetStatus(assetId: string, status: Asset['status']): Promise<void> {
    try {
      const assetRef = doc(db, ASSETS_COLLECTION, assetId);
      await updateDoc(assetRef, { status });
    } catch (error) {
      console.error('Update asset status error:', error);
      throw new Error('상태 업데이트 중 오류가 발생했습니다.');
    }
  },

  async deleteAsset(assetId: string): Promise<void> {
    try {
      const assetRef = doc(db, ASSETS_COLLECTION, assetId);
      await deleteDoc(assetRef);
    } catch (error) {
      console.error('Delete asset error:', error);
      throw new Error('자산 삭제 중 오류가 발생했습니다.');
    }
  }
};

// --- Config Service (관리자 설정) ---
export const ConfigService = {
  async getConfig(): Promise<AdminConfig | null> {
    try {
      const configDoc = await getDoc(doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID));

      if (configDoc.exists()) {
        return configDoc.data() as AdminConfig;
      }

      return null;
    } catch (error) {
      console.error('Get config error:', error);
      return null;
    }
  },

  async saveConfig(config: AdminConfig): Promise<void> {
    try {
      await setDoc(doc(db, CONFIG_COLLECTION, CONFIG_DOC_ID), config);
    } catch (error) {
      console.error('Save config error:', error);
      throw new Error('설정 저장 중 오류가 발생했습니다.');
    }
  }
};

// --- Session Service (테스트 세션 관리) ---
// MVP v2: 정교한 데이터 수집을 위한 세션 저장 서비스
export const SessionService = {
  /**
   * 테스트 세션 저장
   */
  async saveSession(session: TestSession): Promise<boolean> {
    try {
      await setDoc(doc(db, SESSIONS_COLLECTION, session.sessionId), session);

      return true;
    } catch (error) {
      console.error('[SessionService] 세션 저장 실패:', error);
      return false;
    }
  },

  /**
   * 세션 업데이트 (설문 추가 등)
   */
  async updateSession(sessionId: string, data: Partial<TestSession>): Promise<boolean> {
    try {
      await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), data);
      return true;
    } catch (error) {
      console.error('[SessionService] 세션 업데이트 실패:', error);
      return false;
    }
  },

  /**
   * 특정 세션 조회
   */
  async getSession(sessionId: string): Promise<TestSession | null> {
    try {
      const docSnap = await getDoc(doc(db, SESSIONS_COLLECTION, sessionId));
      if (docSnap.exists()) {
        return docSnap.data() as TestSession;
      }
      return null;
    } catch (error) {
      console.error('[SessionService] 세션 조회 실패:', error);
      return null;
    }
  },

  /**
   * 유저별 세션 목록 조회
   */
  async getSessionsByUser(userId: string): Promise<TestSession[]> {
    try {
      const q = query(
        collection(db, SESSIONS_COLLECTION),
        where('userId', '==', userId)
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => doc.data() as TestSession);
    } catch (error) {
      console.error('[SessionService] 유저 세션 조회 실패:', error);
      return [];
    }
  },

  /**
   * 이탈 세션 조회 (분석용)
   */
  async getDropOffSessions(): Promise<TestSession[]> {
    try {
      const snapshot = await getDocs(collection(db, SESSIONS_COLLECTION));
      return snapshot.docs
        .map(doc => doc.data() as TestSession)
        .filter(s => s.dropOff !== undefined);
    } catch (error) {
      console.error('[SessionService] 이탈 세션 조회 실패:', error);
      return [];
    }
  },

  /**
   * 전체 세션 조회 (관리자용)
   */
  async getAllSessions(): Promise<TestSession[]> {
    try {
      const snapshot = await getDocs(collection(db, SESSIONS_COLLECTION));
      return snapshot.docs.map(doc => doc.data() as TestSession);
    } catch (error) {
      console.error('[SessionService] 전체 세션 조회 실패:', error);
      return [];
    }
  }
};

// --- Academy Service (학원 관리) ---
export const AcademyService = {
  // 학원 생성
  async createAcademy(name: string, region: string): Promise<Academy | null> {
    try {
      // 고유 코드 생성 (예: GACHI_A1B2)
      const uniqueSuffix = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
      const code = `GACHI_${uniqueSuffix}`;

      const newAcademy: Academy = {
        id: crypto.randomUUID(),
        code,
        name,
        region,
        createdAt: new Date().toISOString()
      };

      await runTransaction(db, async transaction => {
        const codeRef = doc(db, ACADEMY_JOIN_CODES_COLLECTION, code);
        if ((await transaction.get(codeRef)).exists()) throw new Error('가입 코드가 중복되었습니다. 다시 시도해주세요.');
        transaction.set(doc(db, ACADEMIES_COLLECTION, newAcademy.id), newAcademy);
        transaction.set(codeRef, { academyId: newAcademy.id, name, region, active: true });
      });
      return newAcademy;
    } catch (error) {
      console.error('Create academy error:', error);
      return null;
    }
  },

  // 전체 학원 목록 조회
  async getAcademies(): Promise<Academy[]> {
    try {
      const querySnapshot = await getDocs(collection(db, ACADEMIES_COLLECTION));
      const academies: Academy[] = [];
      querySnapshot.forEach((doc) => {
        academies.push(doc.data() as Academy);
      });
      return academies;
    } catch (error) {
      console.error('Get all academies error:', error);
      return [];
    }
  },

  // 단건 조회 (선생님이 자기 학원의 가입 코드를 확인할 때 사용)
  async getAcademyById(id: string): Promise<Academy | null> {
    try {
      const snap = await getDoc(doc(db, ACADEMIES_COLLECTION, id));
      return snap.exists() ? (snap.data() as Academy) : null;
    } catch (error) {
      console.error('Get academy by id error:', error);
      return null;
    }
  },

  // 학원 코드 검증
  async validateAcademyCode(code: string): Promise<Academy | null> {
    try {
      const normalized = normalizeAcademyCode(code);
      if (!isValidAcademyCode(normalized)) return null;
      const snapshot = await getDoc(doc(db, ACADEMY_JOIN_CODES_COLLECTION, normalized));
      if (!snapshot.exists() || snapshot.data().active !== true) return null;
      const data = snapshot.data();
      return { id: data.academyId, name: data.name, region: data.region, code: normalized, createdAt: '' };
    } catch (error) {
      console.error('Validate academy code error:', error);
      return null;
    }
  },

  // 이전 지점 코드를 새 단건 조회용 목록에 연결한다. 관리자가 검토한 후 화면에서 실행한다.
  async prepareExistingJoinCodes(): Promise<number> {
    const actorUid = auth.currentUser?.uid;
    if (!actorUid) throw new Error('본부 관리자 로그인이 필요합니다.');
    const actor = await getDoc(doc(db, USERS_COLLECTION, actorUid));
    if (!actor.exists() || actor.data().role !== 'ADMIN') throw new Error('본부 관리자만 가입 코드를 연결할 수 있습니다.');
    // 조회 실패를 빈 목록의 성공으로 취급하지 않는다.
    const snapshot = await getDocs(collection(db, ACADEMIES_COLLECTION));
    const academies = snapshot.docs.map(document => ({ ...document.data(), id: document.id } as Academy));
    const codes = academies.map(a => normalizeAcademyCode(a.code));
    if (codes.some(code => !isValidAcademyCode(code)) || new Set(codes).size !== codes.length) throw new Error('기존 가입 코드 형식 또는 중복을 확인해주세요.');
    for (const academy of academies) {
      const ref = doc(db, ACADEMY_JOIN_CODES_COLLECTION, normalizeAcademyCode(academy.code));
      await runTransaction(db, async transaction => {
        const existing = await transaction.get(ref);
        if (existing.exists() && existing.data().academyId !== academy.id) throw new Error('다른 지점에 연결된 코드가 있습니다.');
        transaction.set(ref, { academyId: academy.id, name: academy.name, region: academy.region, active: existing.exists() ? existing.data().active === true : true });
      });
    }
    return academies.length;
  }
};

// --- Curriculum Service (커리큘럼/주제 관리) ---
export const CurriculumService = {
  // 특정 학년 설정 가져오기
  async getConfig(gradeGroup: GradeGroupType): Promise<GradeCurriculumConfig | null> {
    try {
      // 문서 ID는 공백 제거 등을 위해 간단히 처리하거나, 있는 그대로 사용
      // 여기서는 gradeGroup 문자열을 그대로 ID로 사용 (예: "초등 저학년")
      const docRef = doc(db, CURRICULUM_COLLECTION, gradeGroup);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        return docSnap.data() as GradeCurriculumConfig;
      }
      return null;
    } catch (error) {
      console.error('Get curriculum config error:', error);
      return null;
    }
  },

  // 특정 학년 설정 저장/업데이트
  async saveConfig(config: GradeCurriculumConfig): Promise<void> {
    try {
      const docRef = doc(db, CURRICULUM_COLLECTION, config.gradeGroup);
      await setDoc(docRef, config);
    } catch (error) {
      console.error('Save curriculum config error:', error);
      throw new Error('커리큘럼 설정 저장 중 오류가 발생했습니다.');
    }
  },

  // 전체 설정 가져오기 (초기 로딩 등)
  async getAllConfigs(): Promise<GradeCurriculumConfig[]> {
    try {
      const querySnapshot = await getDocs(collection(db, CURRICULUM_COLLECTION));
      const configs: GradeCurriculumConfig[] = [];
      querySnapshot.forEach((doc) => {
        configs.push(doc.data() as GradeCurriculumConfig);
      });
      return configs;
    } catch (error) {
      console.error('Get all curriculum configs error:', error);
      return [];
    }
  }
};

// --- Consultation Service (학부모 상담 신청) ---
const CONSULTATION_REQUESTS_COLLECTION = 'consultation_requests';

export const ConsultationService = {
  watchPendingRequests(academyId: string, listener: (requests: ConsultationRequest[]) => void, onError: () => void) {
    return onSnapshot(query(collection(db, CONSULTATION_REQUESTS_COLLECTION), where('academyId', '==', academyId), where('status', '==', 'PENDING')),
      snapshot => listener(snapshot.docs.map(d => ({ ...d.data(), id: d.id } as ConsultationRequest))), onError);
  },
  // 관리자용: 전체 학원의 상담 요청 조회 (가맹 운영 대시보드)
  async getAllRequests(): Promise<ConsultationRequest[]> {
    try {
      const snapshot = await getDocs(collection(db, CONSULTATION_REQUESTS_COLLECTION));
      return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as ConsultationRequest));
    } catch (error) {
      throw new Error('상담 목록을 불러오지 못했습니다. 다시 확인해주세요.');
    }
  },

  // 선생님용: 우리 학원의 대기 중인 상담 요청 조회
  async getPendingRequests(academyId: string): Promise<ConsultationRequest[]> {
    try {
      const q = query(
        collection(db, CONSULTATION_REQUESTS_COLLECTION),
        where('academyId', '==', academyId),
        where('status', '==', 'PENDING')
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ ...d.data(), id: d.id } as ConsultationRequest));
    } catch (error) {
      throw new Error('상담 목록을 불러오지 못했습니다. 다시 확인해주세요.');
    }
  },

  async markResolved(requestId: string): Promise<boolean> {
    try {
      await ConsultationApi.complete(requestId);
      return true;
    } catch (error) {
      console.error('Resolve consultation request error:', error);
      return false;
    }
  }
};

// --- Manual Service (운영 매뉴얼 — 가맹사업 상황별 대응 문서) ---
const MANUALS_COLLECTION = 'manuals';

export const ManualService = {
  async getAll(): Promise<OperationManual[]> {
    try {
      const snapshot = await getDocs(collection(db, MANUALS_COLLECTION));
      return snapshot.docs.map(d => d.data() as OperationManual);
    } catch (error) {
      console.error('Get manuals error:', error);
      return [];
    }
  },

  async save(manual: OperationManual): Promise<boolean> {
    try {
      await setDoc(doc(db, MANUALS_COLLECTION, manual.id), manual);
      return true;
    } catch (error) {
      console.error('Save manual error:', error);
      return false;
    }
  },

  async delete(id: string): Promise<boolean> {
    try {
      await deleteDoc(doc(db, MANUALS_COLLECTION, id));
      return true;
    } catch (error) {
      console.error('Delete manual error:', error);
      return false;
    }
  }
};

// --- ReadingLog Service (독서 이력) ---
const READING_LOGS_COLLECTION = 'reading_logs';

export const ReadingLogService = {
  async create(log: ReadingLog): Promise<boolean> {
    try {
      await setDoc(doc(db, READING_LOGS_COLLECTION, log.id), withoutUndefined(log));
      return true;
    } catch (error) {
      console.error('Create reading log error:', error);
      return false;
    }
  },

  async getByStudent(studentUid: string): Promise<ReadingLog[]> {
    try {
      const q = query(collection(db, READING_LOGS_COLLECTION), where('studentUid', '==', studentUid));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as ReadingLog)
        .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
    } catch (error) {
      console.error('Get reading logs error:', error);
      return [];
    }
  },

  async delete(id: string): Promise<boolean> {
    try {
      await deleteDoc(doc(db, READING_LOGS_COLLECTION, id));
      return true;
    } catch (error) {
      console.error('Delete reading log error:', error);
      return false;
    }
  }
};

// --- Writing Service (학생 글쓰기 — 제출/AI 분석/교사 확인) ---
const WRITINGS_COLLECTION = 'writings';

export const WritingService = {
  async create(writing: Writing): Promise<boolean> {
    try {
      await setDoc(doc(db, WRITINGS_COLLECTION, writing.id), withoutUndefined(writing));
      return true;
    } catch (error) {
      console.error('Create writing error:', error);
      return false;
    }
  },

  // 학생 본인의 글 목록 (최신순)
  async getByStudent(studentUid: string): Promise<Writing[]> {
    try {
      const q = query(collection(db, WRITINGS_COLLECTION), where('studentUid', '==', studentUid));
      const snapshot = await getDocs(q);
      const confirmations = await getDocs(query(collection(db, WRITING_CONFIRMATIONS_COLLECTION), where('studentUid', '==', studentUid)));
      const confirmed = new Map(confirmations.docs.map(d => [d.id, d.data() as WritingConfirmation]));
      return snapshot.docs
        .map(d => applyWritingConfirmation({ ...d.data(), id: d.id } as Writing, confirmed.get(d.id) || null))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    } catch (error) {
      console.error('Get writings by student error:', error);
      return [];
    }
  },

  // 선생님용: 우리 학원 학생들의 글 (최신순)
  async getByAcademy(academyId: string): Promise<Writing[]> {
    try {
      const q = query(collection(db, WRITINGS_COLLECTION), where('academyId', '==', academyId));
      const snapshot = await getDocs(q);
      const confirmations = await getDocs(query(collection(db, WRITING_CONFIRMATIONS_COLLECTION), where('academyId', '==', academyId)));
      const confirmed = new Map(confirmations.docs.map(d => [d.id, d.data() as WritingConfirmation]));
      return snapshot.docs
        .map(d => applyWritingConfirmation({ ...d.data(), id: d.id } as Writing, confirmed.get(d.id) || null))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    } catch (error) {
      console.error('Get writings by academy error:', error);
      return [];
    }
  },

  // AI 루브릭 분석 결과 저장 (분석 실패 후 재시도 시에도 사용)
  async attachAiReview(writingId: string, aiReview: WritingAiReview): Promise<boolean> {
    try {
      await updateDoc(doc(db, WRITINGS_COLLECTION, writingId), {
        aiReview,
        status: 'AI_REVIEWED'
      });
      return true;
    } catch (error) {
      console.error('Attach AI review error:', error);
      return false;
    }
  },

  // 교사 확인 완료
  async confirm(writingId: string, teacherComment: string, _teacherName?: string): Promise<boolean> {
    try {
      const actorUid = auth.currentUser?.uid;
      if (!actorUid || !teacherComment.trim()) throw new Error('교사 로그인과 코멘트가 필요합니다.');
      await runTransaction(db, async transaction => {
        const ref = doc(db, WRITINGS_COLLECTION, writingId);
        const [snapshot, actor] = await Promise.all([transaction.get(ref), transaction.get(doc(db, USERS_COLLECTION, actorUid))]);
        if (!snapshot.exists() || !actor.exists()) throw new Error('확인할 글 또는 교사 계정이 없습니다.');
        const writing = snapshot.data() as Writing;
        const teacherName = actor.data().name;
        transaction.set(doc(db, WRITING_CONFIRMATIONS_COLLECTION, writingId), {
          writingId, studentUid: writing.studentUid, academyId: writing.academyId,
          teacherUid: actorUid, teacherName, comment: teacherComment.trim(), confirmedAt: serverTimestamp(),
        });
        transaction.update(ref, { teacherComment: teacherComment.trim(), confirmedAt: new Date().toISOString(),
          confirmedBy: teacherName, confirmedByUid: actorUid, status: 'TEACHER_CONFIRMED' });
      });
      return true;
    } catch (error) {
      console.error('Confirm writing error:', error);
      return false;
    }
  }
};

// --- Teacher Quality Service (교사 품질 점검) ---
const QUALITY_CHECKS_COLLECTION = 'teacher_quality_checks';

export const TeacherQualityService = {
  async getAll(): Promise<TeacherQualityCheck[]> {
    try {
      const snapshot = await getDocs(collection(db, QUALITY_CHECKS_COLLECTION));
      return snapshot.docs.map(d => d.data() as TeacherQualityCheck);
    } catch (error) {
      console.error('Get quality checks error:', error);
      return [];
    }
  },

  // 원장용: 우리 학원 교사들의 점검 기록 조회
  async getByAcademy(academyId: string): Promise<TeacherQualityCheck[]> {
    try {
      const q = query(collection(db, QUALITY_CHECKS_COLLECTION), where('academyId', '==', academyId));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => d.data() as TeacherQualityCheck);
    } catch (error) {
      console.error('Get quality checks by academy error:', error);
      return [];
    }
  },

  async getByTeacher(teacherUid: string): Promise<TeacherQualityCheck[]> {
    try {
      const q = query(collection(db, QUALITY_CHECKS_COLLECTION), where('teacherUid', '==', teacherUid));
      const snapshot = await getDocs(q);
      return snapshot.docs
        .map(d => d.data() as TeacherQualityCheck)
        .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
    } catch (error) {
      console.error('Get quality checks by teacher error:', error);
      return [];
    }
  },

  async save(check: TeacherQualityCheck): Promise<boolean> {
    try {
      await setDoc(doc(db, QUALITY_CHECKS_COLLECTION, check.id), check);
      return true;
    } catch (error) {
      console.error('Save quality check error:', error);
      return false;
    }
  }
};

// --- LearningSession Service (차시 관리) ---
export const LearningSessionService = {
  async getAllSessions(): Promise<LearningSession[]> {
    try {
      const querySnapshot = await getDocs(collection(db, LEARNING_SESSIONS_COLLECTION));
      return querySnapshot.docs.map(doc => doc.data() as LearningSession);
    } catch (error) {
      console.error('Get all learning sessions error:', error);
      return [];
    }
  },

  async getApprovedSessions(gradeGroup: GradeGroupType): Promise<LearningSession[]> {
    try {
      const q = query(
        collection(db, LEARNING_SESSIONS_COLLECTION),
        where('gradeGroup', '==', gradeGroup)
      );
      const querySnapshot = await getDocs(q);
      // 상태가 없거나 초안인 차시는 출제하지 않는다.
      return querySnapshot.docs
        .map(doc => ({ ...doc.data(), sessionId: doc.id } as LearningSession))
        .filter(isApproved);
    } catch (error) {
      console.error('Get approved learning sessions error:', error);
      return [];
    }
  },

  // 단건 조회 (인쇄용)
  async getSessionById(sessionId: string): Promise<LearningSession | null> {
    try {
      const snap = await getDoc(doc(db, LEARNING_SESSIONS_COLLECTION, sessionId));
      return snap.exists() ? (snap.data() as LearningSession) : null;
    } catch (error) {
      console.error('Get learning session by id error:', error);
      return null;
    }
  },

  async createSession(session: LearningSession): Promise<void> {
    try {
      await setDoc(doc(db, LEARNING_SESSIONS_COLLECTION, session.sessionId), session);
    } catch (error) {
      console.error('Create learning session error:', error);
      throw error;
    }
  },

  /**
   * 학년군의 차시 번호를 다시 매긴다.
   *
   * 규칙 — "차시 번호는 승인된 차시만 갖는다":
   *   APPROVED → "{학년군} N차시"      (생성일 순 1부터, 항상 연속)
   *   DRAFT    → "{학년군} 검토대기 N"
   *   ARCHIVED → "{학년군} 반려 N"
   *
   * 반려하면 그 번호를 즉시 반납하므로 승인된 차시의 번호가 비거나 꼬이지 않는다.
   * 승인/반려/삭제 직후에 호출한다. (scripts/renumber-sessions.mjs와 규칙을 맞출 것)
   */
  async renumberByGrade(gradeGroup: GradeGroupType): Promise<void> {
    try {
      const q = query(collection(db, LEARNING_SESSIONS_COLLECTION), where('gradeGroup', '==', gradeGroup));
      const snapshot = await getDocs(q);
      const list = snapshot.docs.map(d => d.data() as LearningSession).filter(s => !s.authoringVersion);
      const byDate = (a: LearningSession, b: LearningSession) =>
        String(a.createdAt).localeCompare(String(b.createdAt));

      const desired = new Map<string, string>();
      const label: Record<LearningSessionStatus, (i: number) => string> = {
        APPROVED: i => `${gradeGroup} ${i + 1}차시`,
        DRAFT: i => `${gradeGroup} 검토대기 ${i + 1}`,
        ARCHIVED: i => `${gradeGroup} 반려 ${i + 1}`,
      };
      (['APPROVED', 'DRAFT', 'ARCHIVED'] as LearningSessionStatus[]).forEach(st => {
        list.filter(s => s.status === st).sort(byDate)
          .forEach((s, i) => desired.set(s.sessionId, label[st](i)));
      });

      // 실제로 바뀌는 것만 쓴다 (불필요한 쓰기 방지)
      await Promise.all(
        list
          .filter(s => desired.get(s.sessionId) !== s.title)
          .map(s => updateDoc(doc(db, LEARNING_SESSIONS_COLLECTION, s.sessionId), {
            title: desired.get(s.sessionId),
          }))
      );
    } catch (error) {
      // 번호 정리는 부가 작업이므로, 실패해도 원래 동작(승인·반려·삭제)은 유지한다
      console.error('Renumber learning sessions error:', error);
    }
  },

  async updateSessionStatus(sessionId: string, status: LearningSessionStatus): Promise<void> {
    try {
      await updateDoc(doc(db, LEARNING_SESSIONS_COLLECTION, sessionId), { status });
    } catch (error) {
      console.error('Update learning session status error:', error);
      throw error;
    }
  },

  async deleteSession(sessionId: string): Promise<void> {
    try {
      await deleteDoc(doc(db, LEARNING_SESSIONS_COLLECTION, sessionId));
    } catch (error) {
      console.error('Delete learning session error:', error);
      throw error;
    }
  }
};


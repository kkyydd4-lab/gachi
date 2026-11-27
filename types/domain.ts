export type GradeGroupType = '초등 저학년' | '초등 중학년' | '초등 고학년' | '중등';

export interface Academy {
    id: string;          // 학원 고유 ID (자동생성)
    code: string;        // 가입용 코드 (예: GACHI_TEST)
    name: string;        // 학원명
    region: string;      // 지역
    createdAt: string;   // 생성일
}

export interface CompetencyData {
    label: string;
    score: number;
    average?: number; // 과거 기록 호환용. 검증된 규준이 없어 화면에서는 사용하지 않는다.
    correct: number;  // 맞은 개수
    total: number;    // 전체 문제 수
    answered?: number; // 실제 유효 응답 수 (미응답과 오답 구분)
}

export interface Prescription {
    id: string;
    targetCompetency: string; // 취약 역량
    recommendedBooks: {
        title: string;
        author: string;
        reason: string;
    }[];
    mission: {
        title: string;
        description: string;
    };
}

export interface WrongAnswerRecord {
    questionId: number;
    passageTitle: string;  // 어떤 지문에서 틀렸는지
    category: string;
    errorCode?: ErrorCode;  // 학생이 고른 선택지에 붙어 있던 진단 코드
    question: string;
    options: string[];
    userAnswer: number;
    correctAnswer: number;
    rationale: string;
}

/** 제출 당시 서버 시험지와 응답. 선택한 이유나 서술 능력을 측정한 기록은 아니다. */
export interface AssessmentResponseRecord {
    questionId: number;
    sourceIndex: number;
    category: string;
    question: string;
    options: string[];
    context?: Question['context'];
    selectedAnswer: number | null;
    correctAnswer: number;
    outcome: 'CORRECT' | 'INCORRECT' | 'UNANSWERED';
}

export interface AssessmentResponseEvidence {
    version: 'selected-responses-v1';
    sources: { title: string; content: string }[];
    responses: AssessmentResponseRecord[];
}

// --- 리포트 4수준 밴드 ---
//
// 백분율·백분위 표기는 쓰지 않는다. 문항 수가 적어 한 문항의 진폭이 너무 크고,
// 또래와의 등수를 말하는 것이 이 검사의 목적도 아니다.
// 절단점은 예비검사 뒤 재조정할 잠정값이다(isProvisional).
export type BandLevel = 1 | 2 | 3 | 4;

export interface DomainResult {
    domain: string;        // '어휘력' | '기본 이해력' | '구조 이해력' | '고차 이해력'
    correct: number;
    total: number;
    band: BandLevel | null; // 문항이 MIN_ITEMS_FOR_BAND 미만이면 null — 화면에 밴드를 내지 않는다
}

export interface ErrorPatternItem {
    code: ErrorCode;
    count: number;
    isMain: boolean;       // ERROR_PATTERN_THRESHOLD 이상이면 '주요 오류 패턴'
}

export interface TestResult {
    totalScore: number;
    competencies: CompetencyData[];
    level?: string; // 과거 기록 호환용
    percentile?: number; // 과거 기록 호환용. 새 결과에서는 생성하지 않는다.
    generatedAt: string;
    attemptId?: string;
    scoringVersion?: string;
    learningSessionId?: string;
    formVersion?: string; // 서버가 고정한 시험지 내용의 SHA-256
    gradeAtStart?: string;
    gradeGroup?: GradeGroupType;
    verifiedAt?: string; // 확정 시각 (표시는 보호된 결과 기록을 확인한 후에만 사용)
    verification?: 'SERVER' | 'LEGACY'; // 화면에서 보호된 결과 기록과 연결한 상태
    responseSummary?: { total: number; answered: number; correct: number; unanswered: number };
    responseEvidence?: AssessmentResponseEvidence; // 새 제출부터 저장. 과거 기록을 현재 문항으로 복원하지 않는다.
    // --- 아래 셋이 새 리포트의 본체다 ---
    domains?: DomainResult[];          // 4대 영역별 밴드
    errorPattern?: ErrorPatternItem[]; // 왜 틀렸는가
    overallBand?: BandLevel;           // 종합 수준
    isProvisional?: boolean;           // '잠정 기준' 표기 여부
    wrongAnswers?: WrongAnswerRecord[];
    prescription?: Prescription; // 처방 결과 추가
    teacherNote?: string; // 선생님이 남긴 월간 리포트용 코멘트 (상담 모드에서 작성)
}

export type ConsultationRequestStatus = 'PENDING' | 'DONE';

export interface ConsultationRequest {
    id: string;
    studentUid: string;
    studentName: string;
    academyId: string;
    status: ConsultationRequestStatus;
    requestedAt: string;
    grade?: string;
    contactPhone?: string;
    message?: string;
    preferredAcademyId?: string;
    sharingConsentAt?: string;
    assignedTeacherUid?: string;
    assignedTeacherName?: string;
    assignedAt?: string;
    assignedBy?: string;
    completedAt?: string;
    completedBy?: string;
}

export interface ConsultationInput {
    requestId: string;
    contactPhone: string;
    preferredAcademyId: string;
    message: string;
    sharingConsent: boolean;
}

export interface ConsultationAcademy { id: string; name: string; region: string; }

// --- 운영 매뉴얼 (가맹사업 "구조화" 대응: 상황별 대응 문서) ---
export type ManualCategory =
    | '신규 상담 대응'
    | '학부모 불만 대응'
    | '모집·홍보'
    | '재등록 관리'
    | '교사 관리'
    | '지점 운영';

export interface OperationManual {
    id: string;
    category: ManualCategory;
    title: string;       // 예: "재등록 상담 스크립트"
    content: string;     // 본문 (텍스트/마크다운)
    updatedAt: string;
    updatedBy: string;   // 작성/수정한 관리자 이름
}

// --- 학생 글쓰기 (핵심 루프: 제출 → AI 루브릭 분석 → 교사 확인 → 학부모 리포트) ---
export type WritingStatus = 'SUBMITTED' | 'AI_REVIEWED' | 'TEACHER_CONFIRMED';

export const WRITING_GENRES = ['독서감상문', '일기·생활문', '설명하는 글', '주장하는 글', '기타'] as const;
export type WritingGenre = typeof WRITING_GENRES[number];

export const WRITING_RUBRIC_CRITERIA = ['내용·생각', '글의 짜임', '표현력', '맞춤법·어법'] as const;
export type WritingRubricCriterion = typeof WRITING_RUBRIC_CRITERIA[number];

export interface WritingRubricScore {
    criterion: WritingRubricCriterion;
    score: number;   // 1~5
    comment: string; // 해당 기준에 대한 구체 피드백
}

export interface WritingAiReview {
    rubric: WritingRubricScore[];
    overall: string;      // 총평 (학생에게 보여줄 따뜻한 어조)
    strengths: string;    // 잘한 점
    improvements: string; // 다음에 시도해볼 것
    reviewedAt: string;
}

export interface Writing {
    id: string;
    studentUid: string;
    studentName: string;
    academyId: string;      // 지점 격리용
    gradeGroup: GradeGroupType;
    title: string;
    content: string;
    genre: WritingGenre;
    submittedAt: string;
    status: WritingStatus;
    imageUrls?: string[]; // 손글씨 원본 사진 (최대 5장, Firebase Storage URL)
    aiReview?: WritingAiReview;
    teacherComment?: string; // 교사 최종 코멘트 (확인 완료 시)
    confirmedAt?: string;
    confirmedBy?: string;    // 확인한 교사 이름
    confirmedByUid?: string;
    confirmationVerified?: boolean; // 보호된 확인 기록 조회 후 계산하며 DB에는 저장하지 않음
}

export interface WritingConfirmation {
    writingId: string;
    studentUid: string;
    academyId: string;
    teacherUid: string;
    teacherName: string;
    comment: string;
    confirmedAt: unknown; // 서버 Timestamp
}

// --- 진로·적성 리포트 (역량 + 글쓰기 + 독서 데이터 종합 — 4대 목적의 마지막 축) ---
export interface CareerReport {
    generatedAt: string;
    frame: '흥미·강점 발견' | '진로 탐색'; // 초등 / 중등
    headline: string;              // 한 줄 요약 (예: "이야기를 만들고 전달하는 힘이 자라는 아이")
    observedInterests: string[];   // 관찰된 흥미 키워드
    strengthProfile: string;       // 강점 프로필 서술
    suggestedFields: {
        name: string;              // 분야/직업군
        reason: string;            // 데이터 근거
        activities: string;        // 지금 해볼 수 있는 활동
    }[];
    parentGuide: string;           // 학부모 가이드
    dataSnapshot: {                // 생성 당시 데이터 규모 (신뢰도 표시용)
        testCount: number;
        writingCount: number;
        readingCount: number;
    };
}

// --- 독서 이력 (읽은 책 기록 — 월간 리포트 "이번 달 읽은 책"의 원천 데이터) ---
export interface ReadingLog {
    id: string;
    studentUid: string;
    studentName: string;
    academyId: string;
    bookTitle: string;
    author?: string;
    finishedAt: string;   // 다 읽은 날 (YYYY-MM-DD)
    rating: number;       // 1~5 별점
    review?: string;      // 한줄평
    fromRecommendation?: boolean; // AI 추천 도서에서 "읽었어요"로 기록된 경우
    createdAt: string;
}

// --- 교사 품질 점검 (워터폴 2순위: 교사 품질 관리) ---
export const QUALITY_CHECK_CRITERIA = ['수업 준비도', '피드백 충실도', '학생 소통', '진도 관리'] as const;
export type QualityCheckCriterion = typeof QUALITY_CHECK_CRITERIA[number];

export interface TeacherQualityCheck {
    id: string;
    teacherUid: string;
    teacherName: string;
    academyId: string;
    scores: Record<QualityCheckCriterion, number>; // 각 1~5점
    note?: string;
    checkedAt: string;
    checkedBy: string; // 점검한 관리자 이름
}

export type UserRole = 'STUDENT' | 'TEACHER' | 'ADMIN';

// 연간 성장 프로그램 등록 정보 (ABS 관점: "한 달 수업료"가 아니라 "등록된 과정"으로 재등록을 추적하기 위한 데이터)
export interface ProgramEnrollment {
    name: string;              // 예: "초3·4 글쓰기 기초 완성 과정"
    startDate: string;
    nextRenewalDate?: string;  // 다음 갱신(재등록) 예정일 — 실제 재등록률 계산의 기준
}

export interface UserAccount {
    id: string;
    password: string;
    name: string;
    role: UserRole;          // 역할 추가 (기본값: STUDENT)
    academyId?: string;      // 소속 학원 ID (선생님/학생 공통)
    requestedAcademyId?: string; // 가입 시 희망 지점, 접근 권한을 주지 않음
    academyJoinCode?: string; // 최초 가입 검증용 코드
    teacherApproval?: 'PENDING' | 'APPROVED' | 'REJECTED'; // 화면용 상태, 실제 권한은 별도 승인 기록으로 검증
    assignedTeacherId?: string; // 학생인 경우 담당 선생님 ID
    school: string;
    grade: string;
    phone: string;
    signupDate: string;
    isAdmin?: boolean;       // 하위 호환성 유지 (제거 예정)
    testResult?: TestResult;
    testHistory?: TestResult[];
    isAcademyAdmin?: boolean; // 학원 관리자 여부
    uid?: string;       // Firebase Document ID (for updates/deletes)
    parentPhone?: string; // 학부모 연락처
    program?: ProgramEnrollment; // 등록된 연간 성장 프로그램 (학생)
    careerReport?: CareerReport; // 최신 진로·적성 리포트
    consentAgreedAt?: string; // 표시한 범위의 개인정보 동의 시각
    consentScope?: 'DIAGNOSTIC_V1'; // 첫 진단 계정: AI 학습 기능 이용 동의와 구분
    consentVersion?: string;
    guardianDeclaredAt?: string; // 보호자 자기 확인 시각; 본인·법정대리인 검증 기록이 아님
}

// 문항 난도 — 지문·차시 단위 난이도를 대체한다.
// 한 차시 안에 기초 30% / 표준 45% / 심화 25%를 섞어야 상위권이 갈린다.
export type QuestionLevel = '기초' | '표준' | '심화';

// 오답 진단 코드 7종. 라벨과 학부모용 문구는 data/errorCodes.ts 참고.
export type ErrorCode = 'E-01' | 'E-02' | 'E-03' | 'E-04' | 'E-05' | 'E-06' | 'E-07';

export interface Question {
    id: number;
    category: '어휘력' | '사실적 이해' | '추론적 이해' | '비판적 이해' | '구조적 이해';
    level?: QuestionLevel;
    question: string;
    options: string[];
    answer: number;
    // options와 길이가 같은 배열. 정답 자리는 null, 오답 자리는 진단 코드.
    // 리포트의 "왜 틀렸는가"가 이 값에서 나온다.
    errorCodes?: (ErrorCode | null)[];
    rationale?: string; // AI가 생성한 출제 의도 및 해설
    evidenceQuotes?: string[]; // 검토할 지문 원문 인용
    categoryReason?: string;
    optionRationales?: string[];
    // [New] 고급 문항 유형 (하위 호환성을 위해 Optional 처리)
    type?: 'UNDERLINE_INTENT' | 'BLANK_INFERENCE' | 'BOX_EXAMPLE' | 'SENTENCE_INSERTION' | 'NORMAL';
    context?: {
        content: string;     // 보기 박스 내용
        type?: 'BOX' | 'NONE'; // 렌더링 힌트
    };
    reviewStatus?: {
        passed: boolean;
        feedback: string;
    };
}

export interface DiagnosticPassage {
    assetId?: string;
    subject: string;
    title: string;
    content: string;
    questions: Question[];
}

// 생성된 콘텐츠를 관리하기 위한 자산 타입
export type AssetStatus = 'CANDIDATE' | 'APPROVED' | 'REJECTED';

export interface Asset extends DiagnosticPassage {
    assetId: string;
    gradeGroup: GradeGroupType;
    createdAt: string;
    status: AssetStatus; // 후보(검토전), 승인(학습데이터), 반려
    feedback?: string; // 관리자 피드백
    authoringVersion?: 'gachi-assessment-v1';
    sourceSessionId?: string;
}

// --- 차시(Session) 기반 학습 관리 타입 ---
export type LearningSessionStatus = 'DRAFT' | 'APPROVED' | 'ARCHIVED';

export interface LearningSession {
    sessionId: string;
    gradeGroup: GradeGroupType;
    title: string;       // 예: "1차시 - 기초 실력 다지기"
    assetIds: string[];  // 4개의 Asset ID 목록
    status: LearningSessionStatus;
    createdAt: string;
    authoringVersion?: 'gachi-assessment-v1';
    contentHash?: string;
    authoredPackage?: import('./assessmentAuthoring.js').AssessmentPackage;
}

export interface AdminConfig {
    gradeGroup: GradeGroupType;
    targetSubject: string;
    countPerCategory: Record<string, number>;
    customInstruction?: string; // 관리자가 추가하는 세부 지침
    promptTemplates?: Record<string, string>; // 학년군별 커스텀 프롬프트 템플릿
}

export interface KnowledgeData {
    id: string;
    gradeGroup: GradeGroupType;
    passage: string;
    sampleQuestions: Question[];
    createdAt: string;
}

export interface GradeCurriculumConfig {
    gradeGroup: GradeGroupType;
    topics: string[];
    config: {
        charCount: string;
        style: string;
        generateCount: number;
        instruction?: string;
        basePrompt?: string;
    };
    categories: Record<string, number>;
}

export type AgentStatus = 'PLANNING' | 'WRITING' | 'EXAMINING' | 'FINALIZING';

export interface BlueprintDebugInfo {
    source: 'ADMIN_CUSTOM' | 'SYSTEM_DEFAULT';
    gradeGroup: string;
    architecture: Record<string, number>;
    subjects: string[];
    promptUsed: string;
}

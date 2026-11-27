# 가치인 문해력 평가

초·중등 학생의 문해력을 진단·관리하는 학원용 웹 앱.

## 핵심 기능

1. **문해력 평가** — 학년군별 지문·문항으로 진단, 역량별(어휘력/사실적·추론적·구조적·비판적 이해) 리포트
2. **글쓰기 노트** — 학생 글 제출(직접 입력 또는 손글씨 사진 OCR) → AI 루브릭 분석 → 교사 확인
3. **독서 기록장** — 읽은 책 + 별점 + 한줄평
4. **개인 리포트** — 평가·글·독서 데이터를 종합한 월간 성장 리포트
5. **성장 대시보드** — 회차별 점수 추이 등 성장 시각화

## 기술 구조

- **프론트엔드**: React 19 + Vite + Tailwind CSS 4, `react-router-dom`
- **백엔드**: Firebase (Auth / Firestore / Storage) + Vercel 평가 API. 학생 답안·시험지·점수 확정은 `api/assessment.ts`와 Firebase Admin SDK가 처리한다.
- **AI 기능**: Vercel 함수 `api/gemini.ts` → **Vercel AI Gateway** 경유 (모델 슬러그는 `api/_lib/generate.ts`)
  - 글쓰기 루브릭 분석·처방전·진로 리포트에만 쓴다. **문항 생성에는 쓰지 않는다** (아래 참고)
  - 클라이언트에 AI API 키가 노출되지 않음. Firebase 인증과 실제 계정 권한을 확인하며, 교사는 본부 승인 기록과 소속 지점이 일치해야 호출 가능 (`api/_lib/verifyAuth.ts`, `api/_lib/checkAccountAccess.ts`)
  - 로컬 개발 시에는 `vite.config.ts`의 미들웨어가 동일 로직 처리
- **배포**: Vercel (SPA rewrite는 `vercel.json`)

## 로컬 실행

필요한 것: Node.js 20+

```bash
npm install
npm run dev        # http://localhost:3000
```

환경변수 (`.env` 또는 `.env.local`):

| 변수 | 용도 |
|---|---|
| `VITE_FIREBASE_*` | Firebase 프로젝트 설정 (7개) |
| `FIREBASE_PROJECT_ID` | 평가 서버의 프로젝트 ID. 브라우저 Firebase 프로젝트와 일치해야 함 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 서버 전용 서비스 계정 JSON. Vercel의 서버 환경변수에만 설정하며 `VITE_` 접두사를 사용하지 않음 |
| `GOOGLE_APPLICATION_CREDENTIALS` | 서비스 계정 JSON 환경변수 대신 ADC를 사용할 때의 서버 전용 자격 증명 파일 경로 |
| `AI_GATEWAY_API_KEY` | AI Gateway 인증 (로컬 개발용 — Vercel 배포에서는 OIDC 자동) |

`vercel env pull`로 받으면 민감 값이 자리표시자로 내려올 수 있으니 실제 키는 Vercel 대시보드에서 확인.

## 검사·테스트·빌드

```bash
npx tsc -b         # 타입 체크
npm run test:run   # vitest
npm run test:security # 로컬 Firestore 규칙 허용·차단 검사
node scripts/check-server-imports.mjs # 서버 함수 import 확장자 검사
npm run build      # 프로덕션 빌드
node scripts/verify-deployment.mjs    # 배포된 서버 함수 점검
```

`verify-deployment.mjs`는 배포 직후에 돌린다. 함수가 모두 기동했는지(401), 그리고 서버가 서비스 계정으로 Firestore를 읽을 수 있는지(403)를 확인한다. 관리자 토큰으로 호출하므로 운영 데이터에 아무것도 남기지 않는다. 503이 나오면 `FIREBASE_SERVICE_ACCOUNT_JSON`이 없거나 잘못된 것이며, 그 상태에서는 학생이 진단을 시작할 수 없다.

서버 함수(`api/`)의 상대 import는 **반드시 `.js` 확장자를 붙인다** (소스가 `.ts`라도). Vercel 함수는 Node ESM으로 실행되는데 확장자가 없으면 `ERR_MODULE_NOT_FOUND`로 죽는다. 루트 `tsconfig.json`은 브라우저 번들러 기준이라 이를 통과시키므로 `tsc -b`도 `npm run build`도 잡지 못하고, 배포 후에야 해당 함수만 500 `FUNCTION_INVOCATION_FAILED`로 응답한다. `tsconfig.api.json`이 같은 코드를 Node ESM 규칙으로 다시 읽어 확장자 누락만 걸러낸다.

규칙 검사는 Java 21+와 Node.js 20+가 필요하다. `demo-gachi-security` 프로젝트와 로컬 127.0.0.1:8095만 사용하며 운영 Firebase에 연결하지 않는다. 첫 실행 시 Firebase 에뮬레이터 다운로드에 인터넷이 필요하다. Windows에서는 `.tools/java21/<JRE 폴더>/bin/java.exe`가 있으면 해당 로컬 런타임을 사용한다. `.tools/`와 검사 로그는 버전 관리에서 제외한다.

교사 승인·기존 지점 코드·기존 글 확인의 전환 절차는 [권한 개선 작업 기록](docs/access-control-round2-2026-10-09.md)을 참고한다. 새 규칙만 배포하면 기존 미승인 교사의 이용과 기존 가입 코드 조회가 차단될 수 있으므로 앱과 함께 전환한다.

서버 채점의 인증 설정·기존 결과 보존·운영 전환은 [서버 채점 작업 기록](docs/server-assessment-round3-2026-10-09.md)을 참고한다. 서버 자격 증명이 없으면 새 진단이 시작되지 않는다. 브라우저 직접 채점으로 대체하지 않는다. 보안 검사는 실제 서버 SDK의 동시 제출·마감·정답 비공개까지 가상 데이터로 검사한다.

상담 접수·배정·완료는 `/api/consultation`에서 동일한 서버 인증 설정으로 처리한다. 새 상담 규칙은 브라우저 직접 쓰기를 차단하므로 앱·API·규칙을 함께 전환해야 한다. 공개 메뉴 정리와 기존 학습 기록의 별도 경로, 이전 접수의 동의 확인 절차는 [학부모 상담 작업 기록](docs/parent-entry-consultation-round4-2026-10-09.md)을 참고한다.

## 문항 추가

선택적 서술형은 별도 `/api/short-response`에서 처리한다. 본부가 승인된 초3·4 차시의 지문과 질문·근거·예시를 검토해 한 문항을 연결하면, 객관식 결과 뒤에서 선택적으로 제출할 수 있다. 교사 확인은 원문 인용과 네 기술 기준·확인 의견을 요구하며 객관식 점수에 합산하지 않는다. 서버 인증 설정과 전환·검증 범위는 [서술형 작업 기록](docs/short-response-round6-2026-10-09.md)을 참고한다. 로컬 구현이며 운영 배포와 실제 예비검사는 별도다.

본부의 ‘문항 검토 및 승인’에 GPT 제작 요청문과 새 원본 가져오기 화면이 있다. 외부 GPT에서 지문을 먼저 검토하고 문항을 만든 뒤 JSON을 붙여 넣거나 파일로 가져온다. 지문·질문·보기·정답·해설·실제 인용·영역 선정 이유·보기별 설명을 미리 보고 수정할 수 있다. `/api/assessment-authoring`이 본부 권한을 확인해 초안 저장과 직접 검토 승인을 처리하며, 승인 전에는 출제하지 않는다. 기초·표준·심화는 제작 메모이며 실제 정답률로 검증한 난이도나 학생 등급이 아니다.

새 형식은 평가 원본·연결 지문·선택 서술형을 함께 승인한다. 수정은 새 원본으로 저장하며, 새 승인 시 기존 평가는 새 응시에서 제외한다. 기존 응시 원본과 결과는 보존한다. 새 원본은 기존 브라우저 수정·일괄 삭제 경로로 변경하지 못하므로 앱·API·규칙을 함께 전환한다. [사용 방법과 검증 범위](docs/gpt-authoring-round8-2026-10-10.md), [GPT 제작 요청문](output/가치인-GPT-문항제작-요청문.txt), [입력 형식 예시](output/가치인-GPT-입력형식예시.json)를 참고한다. 예시 파일은 공식 평가 문항이 아니다.

아래 스크립트는 **기존 형식의 지문 자료**를 위한 것이다. 새 제작 원본 JSON은 위 화면으로 등록한다. 기존 자료와 별도 인쇄용 파일을 자동 전환하거나 운영 문항으로 승인하지 않았다.

```bash
node scripts/export-assets.mjs                            현재 문항을 JSON으로 내려받기
node scripts/import-assets.mjs data/exported/<파일>.json          검증만 (기본)
node scripts/import-assets.mjs data/exported/<파일>.json --apply  실제 반영
node scripts/audit-assets.mjs --full                      올라간 데이터 점검
```

작성 규칙은 [`docs/question-format.md`](docs/question-format.md),
발문 유형은 [`docs/question-types.md`](docs/question-types.md)를 따른다.

## 학부모 첫 방문과 가입 준비 상태

첫 화면(`/`)은 평가 안내이며 학부모 가입(`/signup`)과 교사·본부 업무 경로(`/staff/login`, `/staff/signup`)를 구분한다. 새 학부모 가입은 운영 정책과 법정대리인 확인 절차가 미정이므로 준비 중 상태다. 기존 계정 로그인은 유지한다. `data/parentEntryPolicy.ts`의 상태만 바꿔 공개하지 말고 서버의 법정대리인 확인·정식 정책·권리 요청 절차를 먼저 구현한다.

신규 진단 계정의 `DIAGNOSTIC_V1` 동의 범위는 AI 학습 기능과 구분한다. 프로필·AI API와 접근 규칙 변경을 함께 반영해야 한다. [작업 범위와 공개 전 조건](docs/parent-entry-round7-2026-10-09.md)을 확인한다.

## Firebase 보안 규칙 배포

규칙 파일이 접근 제어의 실체다 — 수정 후 반드시 배포할 것.

```bash
firebase deploy --only firestore:rules   # firestore.rules
firebase deploy --only storage           # storage.rules
```

## 관리자 계정

관리자는 일반 Firebase 계정 + Firestore `users` 문서의 `role: 'ADMIN'`으로 결정된다.
최초 1회 부트스트랩: `node scripts/setup-admin.mjs <이메일> <비밀번호> "<이름>"`
(보안 규칙 배포 **전에** 실행해야 role 설정이 가능)

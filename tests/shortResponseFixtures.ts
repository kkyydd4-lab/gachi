import type { ShortResponseTask, ShortResponseSubmission } from '../types/shortResponse';
export const shortSource = { assetId: 'short-source', title: '민재의 선택', content: '민재는 꾸중이 두려워 조각을 숨겼습니다. 소라의 말을 듣고 잘못을 인정했습니다. 조각을 안전하게 치웠습니다.', hash: 'a'.repeat(64) };
export const shortTask: ShortResponseTask = { version: 'b'.repeat(64), sessionId: 'short-form', source: shortSource,
    prompt: '민재의 마음이 어떻게 달라졌나요? 글 속 근거 두 가지로 설명해 주세요.', expectedUnderstanding: '두려워 숨기던 상태에서 잘못을 인정하고 책임지는 변화',
    evidenceExamples: ['꾸중이 두려워', '조각을 안전하게 치웠습니다'], fullExample: '조각을 숨겼지만 잘못을 인정하고 안전하게 치웠습니다. 변화와 행동 근거를 연결했습니다.',
    partialExample: '민재는 솔직해졌습니다. 변화의 방향만 확인했습니다.', rubricVersion: 'reading-explanation-v1', approvedBy: 'admin', approvedName: '본부', approvedAt: '2026-10-09T00:00:00Z' };
export const shortSubmission: ShortResponseSubmission = { attemptId: 'short_attempt_00001', studentUid: 'student-a', studentName: '예시 학생', academyId: 'academy-a', grade: '초등 3학년',
    task: shortTask, text: '처음에는 꾸중이 두려워 조각을 숨겼지만, 나중에는 잘못을 인정했어요. 조각을 안전하게 치운 행동에서 책임지려는 마음을 알 수 있어요.', help: 'NONE', phase: 'AFTER_CHOICE_RESULT', submittedAt: '2026-10-09T01:00:00Z', revision: 0 };

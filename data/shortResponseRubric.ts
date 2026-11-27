import type { ResponseCriterion, ResponseJudgment, ResponseHelp } from '../types/shortResponse.js';
export const RESPONSE_RUBRIC_VERSION = 'reading-explanation-v1' as const;
export const RESPONSE_JUDGMENTS: Record<ResponseJudgment, string> = {
    CONFIRMED: '확인됨', PARTIAL: '부분적으로 확인됨', UNOBSERVED: '이 응답에서는 확인되지 않음',
};
export const RESPONSE_HELP: Record<ResponseHelp, string> = { NONE: '혼자 작성했어요', INPUT: '입력만 도움받았어요', CONTENT: '내용을 생각하는 데 도움받았어요' };
export const RESPONSE_RUBRIC: { criterion: ResponseCriterion; label: string; descriptions: Record<ResponseJudgment, string> }[] = [
    { criterion: 'understanding', label: '내용 이해', descriptions: { CONFIRMED: '질문한 핵심 내용을 지문에 맞게 설명한다.', PARTIAL: '핵심 일부는 맞지만 빠지거나 불명확한 부분이 있다.', UNOBSERVED: '질문한 핵심이 드러나지 않거나 지문과 명백히 어긋난다.' } },
    { criterion: 'evidence', label: '근거 사용', descriptions: { CONFIRMED: '설명과 관련된 서로 다른 구체적 근거 두 가지를 지문에서 사용한다.', PARTIAL: '관련 근거 하나만 있거나 다른 근거가 모호하다.', UNOBSERVED: '관련 근거가 없거나 지문에 없는 내용을 근거로 삼는다.' } },
    { criterion: 'connection', label: '근거와 설명 연결', descriptions: { CONFIRMED: '근거가 설명을 어떻게 뒷받침하는지 읽을 수 있다.', PARTIAL: '근거를 나열하거나 관계의 일부만 설명한다.', UNOBSERVED: '근거와 설명의 관계가 드러나지 않거나 반대로 연결한다.' } },
    { criterion: 'communication', label: '의미 전달', descriptions: { CONFIRMED: '뜻을 이해할 수 있다. 사소한 맞춤법 오류는 허용한다.', PARTIAL: '일부 뜻은 읽을 수 있지만 추가 질문이 필요하다.', UNOBSERVED: '전달하려는 뜻을 파악하기 어렵다. 입력·판독 문제와 구분해 확인한다.' } },
];

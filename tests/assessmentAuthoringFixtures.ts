import { AUTHORING_EXAMPLE } from '../data/assessmentAuthoringPrompt';
import type { AssessmentPackage, AuthoringState } from '../types/assessmentAuthoring';
export const authored = (): AssessmentPackage => structuredClone(AUTHORING_EXAMPLE);
export function withShort(): AssessmentPackage {
    return { ...authored(), shortResponse: { passageIndex: 1, prompt: '책을 정리한 방법과 결과를 지문 근거 두 가지로 설명해주세요.',
        expectedUnderstanding: '주제별 정리와 이름표가 책 찾기에 도움을 주었다는 관계',
        evidenceExamples: ['책을 주제별로 나누었습니다.', '친구들은 원하는 책을 쉽게 찾았습니다.'],
        fullExample: '주제별로 나누고 이름표를 붙여 쉽게 찾았습니다. 방법과 결과를 근거로 연결했습니다.',
        partialExample: '책을 정리했습니다. 방법과 결과의 연결은 추가 확인이 필요합니다.' } };
}
export function authoredState(value = authored(), status: AuthoringState['session']['status'] = 'DRAFT'): AuthoringState {
    return { session: { sessionId: 'gpt_example', title: value.title, gradeGroup: value.gradeGroup, status,
        assetIds: ['gpt_example_p1'], authoringVersion: value.schemaVersion, createdAt: '2026-10-10T00:00:00Z' },
        package: value, contentHash: 'a'.repeat(64), baseSessionId: '' };
}

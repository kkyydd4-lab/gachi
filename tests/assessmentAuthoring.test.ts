import { describe, expect, it } from 'vitest';
import { authored, withShort } from './assessmentAuthoringFixtures';
import { inspectAssessmentPackage as inspect, parseAssessmentPackage as parse } from '../utils/assessmentAuthoring';
import { buildAssessmentPrompt } from '../data/assessmentAuthoringPrompt';
describe('GPT 제작 원본의 형식과 근거 검사', () => {
    it('JSON과 BOM·코드 블록을 받아도 자동 승인을 만들지 않는다', () => {
        for (const raw of [JSON.stringify(authored()), '\uFEFF```json\n' + JSON.stringify(authored()) + '\n```']) {
            const result = parse(raw); expect(result.errors).toEqual([]); expect(result.value).toEqual(authored());
            expect(result.warnings.join(' ')).toContain('정답의 유일성');
            expect(result.value).not.toHaveProperty('status');
        }
    });
    it('JSON 설명 혼합과 너무 큰 파일을 거부한다', () => {
        expect(parse('다음은 JSON입니다. ' + JSON.stringify(authored())).value).toBeUndefined();
        expect(parse(' '.repeat(250001)).errors).toHaveLength(1);
    });
    it.each([0, 6, 1.5, '1', null])('정답 %s를 임의로 교정하지 않는다', answer => {
        const p = authored(); (p.passages[0].questions[0] as any).answer = answer;
        expect(inspect(p).errors.join(' ')).toContain('정답 번호');
    });
    it('본문에 없는 인용과 공백만 다른 중복 보기를 검출하고 수정할 원본은 유지한다', () => {
        const p = authored(), q = p.passages[0].questions[0]; q.evidenceQuotes = ['본문에 없는 문장']; q.options[1] = '  ' + q.options[0] + '  ';
        const result = inspect(p); expect(result.value).toBeDefined();
        expect(result.errors.join(' ')).toContain('같은 보기'); expect(result.errors.join(' ')).toContain('지문에 없습니다');
    });
    it('지원하는 밑줄 표식과 줄바꿈은 인용 일치 검사에 반영한다', () => {
        const p = authored(); p.passages[0].content = '지우는\n친구들과 ㉠[밑줄:책을 주제별로 나누었습니다.]';
        expect(inspect(p).errors).toEqual([]);
    });
    it('인용이 실제로 있어도 정답·영역의 타당성이 자동 확정되지는 않는다', () => {
        const p = authored(), q = p.passages[0].questions[0]; q.category = '추론적 이해'; q.options[0] = '책을 주제별로 나누었습니다.';
        const result = inspect(p); expect(result.errors).toEqual([]);
        expect(result.warnings.join(' ')).toContain('추론보다 사실 확인');
    });
    it.each(['status', 'approvedBy', 'createdAt', 'sessionId'])('GPT가 시스템 항목 %s를 넣으면 거부한다', field => {
        expect(inspect({ ...authored(), [field]: '임의 값' }).value).toBeUndefined();
    });
    it('보기별 설명·영역 선정 이유를 필수로 받고 HTML을 거부한다', () => {
        for (const patch of [{ optionRationales: [] }, { categoryReason: '' }, { question: '<script>test</script>' }]) {
            const p = authored(); Object.assign(p.passages[0].questions[0], patch); expect(inspect(p).errors.length).toBeGreaterThan(0);
        }
    });
    it('오답 참고 유형은 정답 위치에 null을 요구한다', () => {
        const p = authored(), q = p.passages[0].questions[0]; q.errorCodes = [null, 'E-01', 'E-02', 'E-03', 'E-04']; expect(inspect(p).errors).toEqual([]);
        q.errorCodes[1] = null; expect(inspect(p).errors.join(' ')).toContain('정답 자리');
        (q.errorCodes as any)[1] = ['E-01']; expect(inspect(p).errors.join(' ')).toContain('정답 자리');
    });
    it('서술형은 해당 지문의 서로 다른 근거 두 개와 대상 학년을 확인한다', () => {
        expect(inspect(withShort()).errors).toEqual([]);
        const p = withShort(); p.shortResponse!.evidenceExamples[1] = p.shortResponse!.evidenceExamples[0]; expect(inspect(p).errors.length).toBeGreaterThan(0);
        p.shortResponse!.passageIndex = 2; expect(inspect(p).value).toBeUndefined();
        expect(inspect({ ...withShort(), gradeGroup: '중등' }).value).toBeUndefined();
        const missingRequest = withShort(); missingRequest.shortResponse!.prompt = '내용을 설명해주세요.'; expect(inspect(missingRequest).errors.length).toBeGreaterThan(0);
    });
    it('선택한 학년을 제작 요청문과 출력 예시에 모두 반영한다', () => {
        const prompt = buildAssessmentPrompt('중등'); expect(prompt).toContain('대상은 중등'); expect(prompt).toContain('"gradeGroup": "중등"');
    });
});

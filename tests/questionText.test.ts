import { describe, it, expect } from 'vitest';
import { plainQuestionText } from '../utils/questionText';

describe('plainQuestionText — 발문의 지문용 마크업 숨기기', () => {
    it('밑줄 마크업을 지우고 마커만 남긴다', () => {
        expect(plainQuestionText('밑줄 친 ㉠[밑줄:꼼꼼하게]와 의미가 가장 가까운 것은?'))
            .toBe('밑줄 친 ㉠와 의미가 가장 가까운 것은?');
    });

    it('문장밑줄은 문장 전체를 지운다 — 남기면 지문을 볼 필요가 없어진다', () => {
        expect(plainQuestionText('밑줄 친 ㉡[문장밑줄:이렇게 동물을 사람처럼 표현하는 것을 \'의인화\'라고 불러요.]를 통해 알 수 있는 것은?'))
            .toBe('밑줄 친 ㉡를 통해 알 수 있는 것은?');
    });

    it('마커 없는 [빈칸]은 글자 "빈칸"으로 바꾼다', () => {
        expect(plainQuestionText('지문의 [빈칸]에 들어가기에 가장 알맞은 말은?'))
            .toBe('지문의 빈칸에 들어가기에 가장 알맞은 말은?');
    });

    it('마커 붙은 [빈칸]은 마커만 남긴다', () => {
        expect(plainQuestionText('㉠[빈칸]에 들어가기에 가장 알맞은 말은?'))
            .toBe('㉠에 들어가기에 가장 알맞은 말은?');
    });

    it('한 발문에 여러 개가 있어도 모두 처리한다', () => {
        expect(plainQuestionText('㉠[밑줄:가]와 ㉡[밑줄:나]의 관계는?'))
            .toBe('㉠와 ㉡의 관계는?');
    });

    it('빈칸 괄호의 공백을 건드리지 않는다 — 줄이면 표기가 깨진다', () => {
        const stem = '지문의 흐름상 빈칸 (   ㉮   )에 들어갈 알맞은 말은?';
        expect(plainQuestionText(stem)).toBe(stem);
    });

    it('마크업이 없는 발문은 그대로 둔다', () => {
        const stem = '이 글의 중심 내용으로 가장 적절한 것은?';
        expect(plainQuestionText(stem)).toBe(stem);
    });

    it('문자열이 아니면 빈 문자열을 돌려준다', () => {
        expect(plainQuestionText(undefined as unknown as string)).toBe('');
        expect(plainQuestionText(null as unknown as string)).toBe('');
    });
});

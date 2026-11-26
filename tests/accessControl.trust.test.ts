import { describe, expect, it } from 'vitest';
import { applyTeacherApproval, applyWritingConfirmation, buildSignupProfile, isApprovedTeacher } from '../utils/accessControl';
import { user } from './trustFixtures';
import type { Writing, WritingConfirmation } from '../types';

describe('가입 요청과 보호된 승인 기록', () => {
    it('최소 정보 진단 가입의 동의 범위·문안 버전·보호자 자기 확인을 보존한다', () => {
        const profile = buildSignupProfile({ ...user, school: '', phone: '', parentPhone: '', consentScope: 'DIAGNOSTIC_V1',
            consentVersion: 'parent-diagnostic-v1', guardianDeclaredAt: '2026-10-09' });
        expect(profile).toMatchObject({ school: '', phone: '', parentPhone: '', consentScope: 'DIAGNOSTIC_V1', consentVersion: 'parent-diagnostic-v1', guardianDeclaredAt: '2026-10-09' });
        expect(profile).not.toHaveProperty('password');
    });
    it('가입자가 보낸 승인·원장 권한·결과·비밀번호를 프로필에 복사하지 않는다', () => {
        const profile = buildSignupProfile({ ...user, role: 'TEACHER', academyId: 'academy-a',
            academyJoinCode: ' gachi_a ', teacherApproval: 'APPROVED', isAcademyAdmin: true });
        expect(profile).toMatchObject({ academyId: '', requestedAcademyId: 'academy-a', academyJoinCode: 'GACHI_A', teacherApproval: 'PENDING', isAcademyAdmin: false });
        expect(profile).not.toHaveProperty('password');
        expect(profile).not.toHaveProperty('uid');
        expect(() => buildSignupProfile({ ...user, role: 'ADMIN' })).toThrow();
    });
    it('이전 프로필의 승인 표시만으로 교사 권한을 주지 않는다', () => {
        const teacher = { ...user, role: 'TEACHER' as const, academyId: 'academy-a', teacherApproval: 'APPROVED' as const };
        for (const approval of [null, { active: false, academyId: 'academy-a' }, { active: true, academyId: 'academy-b' }]) {
            expect(isApprovedTeacher(applyTeacherApproval(teacher, approval))).toBe(false);
        }
        expect(isApprovedTeacher(applyTeacherApproval(teacher, { active: true, academyId: 'academy-a' }))).toBe(true);
    });
});

describe('학부모에게 표시하는 교사 확인 근거', () => {
    const writing = { id: 'writing-a', studentUid: user.uid, academyId: 'academy-a', status: 'TEACHER_CONFIRMED',
        teacherComment: '검증되지 않은 코멘트', confirmedBy: '이전 이름', confirmationVerified: true } as Writing;
    const confirmation = { writingId: writing.id, studentUid: user.uid, academyId: 'academy-a', teacherUid: 'teacher-a',
        teacherName: '확인 교사', comment: '실제 확인 의견', confirmedAt: { toDate: () => new Date('2026-10-09T00:00:00Z') } } as unknown as WritingConfirmation;
    it('보호된 확인 기록이 없으면 기존 확인 플래그·코멘트를 숨긴다', () => {
        expect(applyWritingConfirmation(writing, null)).toMatchObject({ status: 'SUBMITTED', confirmationVerified: false });
        expect(applyWritingConfirmation(writing, null)).not.toHaveProperty('teacherComment');
    });
    it('다른 학생·글·지점의 확인 기록을 적용하지 않는다', () => {
        for (const patch of [{ writingId: 'other' }, { studentUid: 'other' }, { academyId: 'other' }]) {
            expect(applyWritingConfirmation(writing, { ...confirmation, ...patch }).confirmationVerified).toBe(false);
        }
    });
    it('확인된 코멘트와 교사 및 시각을 보호된 기록에서 가져온다', () => {
        expect(applyWritingConfirmation(writing, confirmation)).toMatchObject({ status: 'TEACHER_CONFIRMED',
            teacherComment: confirmation.comment, confirmedBy: confirmation.teacherName, confirmedByUid: 'teacher-a',
            confirmedAt: '2026-10-09T00:00:00.000Z', confirmationVerified: true });
    });
});

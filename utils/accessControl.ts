import { UserAccount, Writing, WritingConfirmation } from '../types';
export const normalizeAcademyCode = (code: string) => code.trim().toUpperCase();
export const isValidAcademyCode = (code: string) => /^[A-Z0-9_-]{3,64}$/.test(code);
export const isApprovedTeacher = (user: UserAccount | null) => !!user && user.role === 'TEACHER'
    && user.teacherApproval === 'APPROVED' && !!user.academyId;

/** 가입 요청에서 승인·원장 권한을 복사하지 않는다. */
export function buildSignupProfile(user: UserAccount) {
    if (user.role !== 'STUDENT' && user.role !== 'TEACHER') throw new Error('가입할 수 없는 역할입니다.');
    const base = {
        id: user.id.trim().toLowerCase(), name: user.name, role: user.role, school: user.school || '',
        grade: user.grade || '', phone: user.phone, parentPhone: user.parentPhone || '',
        signupDate: user.signupDate, consentAgreedAt: user.consentAgreedAt || '',
        academyJoinCode: normalizeAcademyCode(user.academyJoinCode || ''), isAcademyAdmin: false,
        ...(user.role === 'STUDENT' && user.consentScope === 'DIAGNOSTIC_V1' ? {
            consentScope: user.consentScope, consentVersion: user.consentVersion || '', guardianDeclaredAt: user.guardianDeclaredAt || '',
        } : {}),
    };
    return user.role === 'TEACHER'
        ? { ...base, academyId: '', requestedAcademyId: user.academyId || user.requestedAcademyId || '', teacherApproval: 'PENDING' as const }
        : { ...base, academyId: user.academyId || '' };
}

/** 과거 프로필의 승인 플래그 대신 본부만 쓸 수 있는 승인 기록을 확인한다. */
export function applyTeacherApproval(user: UserAccount, approval: { active?: boolean; academyId?: string } | null): UserAccount {
    if (user.role !== 'TEACHER') return user;
    const approved = approval?.active === true && !!user.academyId && approval.academyId === user.academyId;
    return { ...user, teacherApproval: approved ? 'APPROVED' : user.teacherApproval === 'REJECTED' ? 'REJECTED' : 'PENDING' };
}

/** 보호된 교사 확인 기록만 학부모 리포트의 확정 코멘트로 인정한다. */
export function applyWritingConfirmation(writing: Writing, confirmation: WritingConfirmation | null): Writing {
    const { teacherComment: _comment, confirmedBy: _by, confirmedByUid: _uid, confirmedAt: _at, confirmationVerified: _verified, ...original } = writing;
    if (!confirmation || confirmation.writingId !== writing.id || confirmation.studentUid !== writing.studentUid
        || confirmation.academyId !== writing.academyId || !confirmation.teacherUid || typeof confirmation.comment !== 'string') {
        return { ...original, status: writing.status === 'TEACHER_CONFIRMED' ? writing.aiReview ? 'AI_REVIEWED' : 'SUBMITTED' : writing.status, confirmationVerified: false };
    }
    const timestamp = confirmation.confirmedAt as { toDate?: () => Date } | string | undefined;
    const confirmedAt = typeof timestamp === 'string' ? timestamp : timestamp?.toDate?.().toISOString() || '';
    return { ...original, status: 'TEACHER_CONFIRMED', teacherComment: confirmation.comment,
        confirmedBy: confirmation.teacherName, confirmedByUid: confirmation.teacherUid, confirmedAt, confirmationVerified: true };
}

import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { ConsultationInput, ConsultationRequest } from '../../types/domain.js';

export class ConsultationError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
type Command = { action: 'directory' } | { action: 'status' }
    | ({ action: 'create' } & ConsultationInput)
    | { action: 'assign'; requestId: string; academyId: string; teacherUid: string; expectedAcademyId: string; expectedTeacherUid: string }
    | { action: 'complete'; requestId: string };
const fail = (status: number, message: string): never => { throw new ConsultationError(status, message); };
const identifier = (value: unknown, optional = false): string => {
    if (optional && value === '') return '';
    if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) return fail(400, '상담 정보를 확인해주세요.');
    return value;
};
export function validateConsultation(value: unknown): Command {
    if (!value || typeof value !== 'object') return fail(400, '상담 정보를 확인해주세요.');
    const body = value as Record<string, unknown>;
    if (body.action === 'directory' || body.action === 'status') return { action: body.action };
    const requestId = identifier(body.requestId);
    if (body.action === 'complete') return { action: 'complete', requestId };
    if (body.action === 'assign') return { action: 'assign', requestId, academyId: identifier(body.academyId),
        teacherUid: identifier(body.teacherUid), expectedAcademyId: identifier(body.expectedAcademyId, true), expectedTeacherUid: identifier(body.expectedTeacherUid ?? '', true) };
    if (body.action !== 'create') return fail(400, '지원하지 않는 상담 요청입니다.');
    if (body.sharingConsent !== true) return fail(400, '상담 담당자에게 정보 전달 동의를 확인해주세요.');
    if (typeof body.contactPhone !== 'string' || !/^[\d+ ()-]{8,25}$/.test(body.contactPhone)
        || !/^\d{9,15}$/.test(body.contactPhone.replace(/\D/g, ''))) return fail(400, '연락 가능한 보호자 전화번호를 입력해주세요.');
    if (typeof body.message !== 'string' || body.message.length > 1000) return fail(400, '문의 내용은 1,000자 이내로 입력해주세요.');
    return { action: 'create', requestId, contactPhone: body.contactPhone.trim(), preferredAcademyId: identifier(body.preferredAcademyId, true),
        message: body.message.trim(), sharingConsent: true };
}

async function approvedTeacher(db: Firestore, tx: Transaction, uid: string, academyId: string) {
    const [person, approval, academy] = await Promise.all([
        tx.get(db.doc(`users/${uid}`)), tx.get(db.doc(`teacher_approvals/${uid}`)), tx.get(db.doc(`academies/${academyId}`)),
    ]);
    return person.exists && person.data()?.role === 'TEACHER' && person.data()?.academyId === academyId
        && approval.data()?.active === true && approval.data()?.academyId === academyId && academy.exists && academy.data()?.active !== false;
}

export async function executeConsultation(db: Firestore, uid: string, command: Command, clock = () => Date.now()): Promise<unknown> {
    return db.runTransaction(async tx => {
        const person = await tx.get(db.doc(`users/${uid}`));
        const profile = person.data();
        if (!profile) return fail(403, '이용 계정을 확인해주세요.');
        if (command.action === 'directory' || command.action === 'status' || command.action === 'create') {
            if (profile.role !== 'STUDENT') return fail(403, '학생·보호자 계정으로 이용해주세요.');
        }
        if (command.action === 'directory') {
            const academies = await tx.get(db.collection('academies'));
            return academies.docs.filter(d => d.data().active !== false).map(d => ({ id: d.id, name: String(d.data().name || ''), region: String(d.data().region || '') }));
        }
        if (command.action === 'status') {
            const state = await tx.get(db.doc(`consultation_states/${uid}`));
            const records = await tx.get(db.collection('consultation_requests').where('studentUid', '==', uid));
            const list = records.docs.map(d => ({ ...d.data(), id: d.id } as ConsultationRequest));
            const sorted = list.sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || (b.requestedAt || '').localeCompare(a.requestedAt || ''));
            return sorted.find(r => r.status === 'PENDING') || list.find(r => r.id === state.data()?.requestId) || sorted[0] || null;
        }
        const ref = db.doc(`consultation_requests/${command.requestId}`);
        const existing = await tx.get(ref);
        const request = existing.data() as ConsultationRequest | undefined;
        const now = new Date(clock()).toISOString();
        if (command.action === 'create') {
            if (request) {
                if (request.studentUid !== uid) return fail(403, '이용할 수 없는 상담 요청입니다.');
                if (request.sharingConsentAt || request.status === 'DONE') return { ...request, id: ref.id };
            }
            // 학생별 상태 문서의 충돌을 이용해 동시·다른 창 신청도 하나의 대기 요청으로 묶는다.
            const stateRef = db.doc(`consultation_states/${uid}`);
            await tx.get(stateRef);
            const history = await tx.get(db.collection('consultation_requests').where('studentUid', '==', uid));
            const pending = history.docs.find(d => d.data().status === 'PENDING');
            if (command.preferredAcademyId) {
                const preferred = await tx.get(db.doc(`academies/${command.preferredAcademyId}`));
                if (!preferred.exists || preferred.data()?.active === false) return fail(400, '희망 지점을 다시 선택해주세요.');
            }
            if (pending) {
                if (pending.data().sharingConsentAt) return { ...pending.data(), id: pending.id };
                const upgraded = { ...pending.data(), id: pending.id, grade: String(profile.grade || ''), contactPhone: command.contactPhone,
                    message: command.message, preferredAcademyId: command.preferredAcademyId, sharingConsentAt: now };
                tx.set(pending.ref, upgraded);
                tx.set(stateRef, { requestId: pending.id, updatedAt: now });
                return upgraded;
            }
            // 희망 지점과 실제 담당 지점은 분리한다. 본부가 승인 교사를 지정하면 배정이 완료된다.
            const created: ConsultationRequest = { id: ref.id, studentUid: uid, studentName: String(profile.name || ''),
                grade: String(profile.grade || ''), academyId: '', status: 'PENDING', requestedAt: now,
                contactPhone: command.contactPhone, message: command.message, preferredAcademyId: command.preferredAcademyId,
                sharingConsentAt: now, assignedTeacherUid: '' };
            tx.create(ref, created);
            tx.set(stateRef, { requestId: ref.id, updatedAt: now });
            return created;
        }
        if (!request) return fail(404, '상담 요청을 찾을 수 없습니다.');
        if (command.action === 'assign') {
            if (profile.role !== 'ADMIN') return fail(403, '본부에서 상담을 배정할 수 있습니다.');
            if (request.status !== 'PENDING' || request.academyId !== command.expectedAcademyId
                || (request.assignedTeacherUid || '') !== command.expectedTeacherUid) return fail(409, '상담 상태가 변경되었습니다. 목록을 새로 확인해주세요.');
            // 예전 요청은 정보 전달 동의가 없으므로 기존 학생의 소속 지점 안에서만 배정한다.
            if (!request.sharingConsentAt) {
                const student = await tx.get(db.doc(`users/${request.studentUid}`));
                if (student.data()?.academyId !== command.academyId) return fail(409, '이전 접수는 보호자에게 새 상담 신청을 안내해주세요.');
            }
            if (!await approvedTeacher(db, tx, command.teacherUid, command.academyId)) return fail(400, '해당 지점의 승인된 담당 교사를 선택해주세요.');
            const teacher = await tx.get(db.doc(`users/${command.teacherUid}`));
            const updated = { ...request, id: ref.id, academyId: command.academyId, assignedTeacherUid: command.teacherUid,
                assignedTeacherName: String(teacher.data()?.name || ''), assignedAt: now, assignedBy: uid };
            tx.set(ref, updated);
            return updated;
        }
        if (profile.role !== 'ADMIN') {
            if (!request.academyId || !await approvedTeacher(db, tx, uid, request.academyId)
                || (request.assignedTeacherUid && request.assignedTeacherUid !== uid && profile.isAcademyAdmin !== true)) {
                return fail(403, '담당 상담만 완료 처리할 수 있습니다.');
            }
        }
        if (request.status === 'DONE') return { ...request, id: ref.id };
        const completed = { ...request, id: ref.id, status: 'DONE' as const, completedAt: now, completedBy: uid };
        tx.set(ref, completed);
        return completed;
    });
}

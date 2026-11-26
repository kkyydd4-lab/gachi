import React, { useState } from 'react';
import { UserAccount, Academy } from '../../types';

interface UserEditModalProps {
    user: UserAccount;
    academies: Academy[];
    onClose: () => void;
    onSave: (user: UserAccount) => void;
}

const UserEditModal: React.FC<UserEditModalProps> = ({
    user,
    academies,
    onClose,
    onSave
}) => {
    const [editedUser, setEditedUser] = useState<UserAccount>({ ...user, academyId: user.academyId || user.requestedAcademyId || '' });

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
            <div className="bg-white rounded-[2rem] w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl animate-scale-in">
                <div className="p-6 border-b border-gray-100 bg-navy text-white flex justify-between items-center">
                    <h3 className="font-bold text-lg">사용자 정보 수정</h3>
                    <button onClick={onClose}><span className="material-symbols-outlined">close</span></button>
                </div>
                <div className="p-6 space-y-4">
                    {user.role !== 'ADMIN' && <div>
                        <label htmlFor="account-role" className="block text-sm font-bold text-navy mb-1">계정 역할</label>
                        <select id="account-role" value={editedUser.role} className="w-full p-3 rounded-xl border border-gray-200"
                            onChange={e => setEditedUser({ ...editedUser, role: e.target.value as 'STUDENT' | 'TEACHER', teacherApproval: 'PENDING', isAcademyAdmin: false })}>
                            <option value="STUDENT">학생</option><option value="TEACHER">교사</option>
                        </select>
                    </div>}
                    <div>
                        <label className="block text-sm font-bold text-navy mb-1">이름</label>
                        <input
                            type="text"
                            value={editedUser.name}
                            onChange={e => setEditedUser({ ...editedUser, name: e.target.value })}
                            className="w-full p-3 rounded-xl border border-gray-200"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-navy mb-1">학교</label>
                        <input
                            type="text"
                            value={editedUser.school}
                            onChange={e => setEditedUser({ ...editedUser, school: e.target.value })}
                            className="w-full p-3 rounded-xl border border-gray-200"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-navy mb-1">학년/직급</label>
                        <input
                            type="text"
                            value={editedUser.grade}
                            onChange={e => setEditedUser({ ...editedUser, grade: e.target.value })}
                            className="w-full p-3 rounded-xl border border-gray-200"
                        />
                    </div>
                    {/* 아카데미 선택 (선생님/학생 공통) */}
                    <div>
                        <label htmlFor="account-academy" className="block text-sm font-bold text-navy mb-1">소속 학원</label>
                        <select
                            id="account-academy"
                            value={editedUser.academyId || ''}
                            onChange={e => setEditedUser({ ...editedUser, academyId: e.target.value })}
                            className="w-full p-3 rounded-xl border border-gray-200"
                        >
                            <option value="">소속 없음</option>
                            {academies.map(a => (
                                <option key={a.id} value={a.id}>{a.name} ({a.region})</option>
                            ))}
                        </select>
                    </div>
                    {editedUser.role === 'STUDENT' && (
                        <div className="border-t border-gray-100 pt-4 mt-2 space-y-4">
                            <p className="text-xs font-black text-gray-400 uppercase tracking-wider">등록 과정 (연간 성장 프로그램)</p>
                            <div>
                                <label className="block text-sm font-bold text-navy mb-1">과정명</label>
                                <input
                                    type="text"
                                    value={editedUser.program?.name || ''}
                                    onChange={e => setEditedUser({
                                        ...editedUser,
                                        program: { ...editedUser.program, name: e.target.value, startDate: editedUser.program?.startDate || new Date().toISOString().slice(0, 10) }
                                    })}
                                    placeholder="예: 초3·4 글쓰기 기초 완성 과정"
                                    className="w-full p-3 rounded-xl border border-gray-200"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-sm font-bold text-navy mb-1">시작일</label>
                                    <input
                                        type="date"
                                        value={editedUser.program?.startDate || ''}
                                        onChange={e => setEditedUser({
                                            ...editedUser,
                                            program: { name: editedUser.program?.name || '', ...editedUser.program, startDate: e.target.value }
                                        })}
                                        className="w-full p-3 rounded-xl border border-gray-200"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-navy mb-1">다음 갱신일</label>
                                    <input
                                        type="date"
                                        value={editedUser.program?.nextRenewalDate || ''}
                                        onChange={e => setEditedUser({
                                            ...editedUser,
                                            program: { name: editedUser.program?.name || '', startDate: editedUser.program?.startDate || new Date().toISOString().slice(0, 10), ...editedUser.program, nextRenewalDate: e.target.value }
                                        })}
                                        className="w-full p-3 rounded-xl border border-gray-200"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                    {editedUser.role === 'TEACHER' && (
                        <div className="space-y-3 mt-4">
                            <label htmlFor="teacher-approval" className="block text-sm font-bold text-navy">교사 이용 승인</label>
                            <select id="teacher-approval" value={editedUser.teacherApproval || 'PENDING'}
                                onChange={e => setEditedUser({ ...editedUser, teacherApproval: e.target.value as UserAccount['teacherApproval'], isAcademyAdmin: false })}
                                className="w-full p-3 rounded-xl border border-gray-200">
                                <option value="PENDING">승인 대기 · 접근 차단</option><option value="APPROVED">이용 승인</option><option value="REJECTED">반려 · 접근 차단</option>
                            </select>
                            <p className="text-xs text-gray-500">소속 지점을 확인한 뒤 승인해주세요. 대기 또는 반려로 저장하면 기존 승인도 취소됩니다.</p>
                            <div className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="isAcademyAdmin"
                                checked={editedUser.isAcademyAdmin || false}
                                disabled={editedUser.teacherApproval !== 'APPROVED'}
                                onChange={e => setEditedUser({ ...editedUser, isAcademyAdmin: e.target.checked })}
                                className="w-5 h-5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <label htmlFor="isAcademyAdmin" className="text-sm font-bold text-navy">학원 원장님 권한 부여</label>
                            </div>
                        </div>
                    )}
                </div>
                <div className="p-6 border-t border-gray-100 flex gap-2">
                    <button
                        onClick={() => onSave(editedUser)}
                        disabled={editedUser.role === 'TEACHER' && editedUser.teacherApproval === 'APPROVED' && !editedUser.academyId}
                        className="flex-1 bg-indigo-600 text-white font-bold py-3 rounded-xl hover:bg-indigo-700 transition-colors"
                    >
                        저장하기
                    </button>
                    <button
                        onClick={onClose}
                        className="flex-1 bg-gray-100 text-gray-600 font-bold py-3 rounded-xl hover:bg-gray-200 transition-colors"
                    >
                        취소
                    </button>
                </div>
            </div>
        </div>
    );
};

export default UserEditModal;

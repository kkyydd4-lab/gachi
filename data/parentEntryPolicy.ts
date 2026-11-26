/** 운영 정책과 법정대리인 동의 확인 절차가 준비된 뒤 별도 검토하여 공개한다. */
export const parentEntryPolicy = {
    version: 'parent-diagnostic-v1-draft',
    status: 'DRAFT' as 'DRAFT' | 'READY',
    retention: '',
    privacyContact: '',
    privacyPolicyUrl: '',
    guardianVerificationAvailable: false, // 확인 절차 구현·검증 전에는 가입을 열지 않는다.
};

export const isParentSignupReady = () => parentEntryPolicy.status === 'READY'
    && parentEntryPolicy.guardianVerificationAvailable
    && !!parentEntryPolicy.retention.trim() && !!parentEntryPolicy.privacyContact.trim()
    && /^https:\/\//.test(parentEntryPolicy.privacyPolicyUrl);

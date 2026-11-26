import { expect, it } from 'vitest';
import { isParentSignupReady, parentEntryPolicy } from '../data/parentEntryPolicy';

it('실제 운영 정책·법정대리인 확인 절차는 미확정이며 공개 가입을 열지 않는다', () => {
    expect(parentEntryPolicy.status).toBe('DRAFT');
    expect(parentEntryPolicy.guardianVerificationAvailable).toBe(false);
    expect(isParentSignupReady()).toBe(false);
});

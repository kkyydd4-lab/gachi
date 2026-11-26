import { describe, expect, it } from 'vitest';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, writeBatch, doc, Timestamp } from 'firebase/firestore';
import { withoutUndefined } from '../utils/firestoreData';
import { scoreAssessment } from '../utils/assessment';
import { passages, allCorrect } from './trustFixtures';

describe('Firestore 선택 필드 직렬화', () => {
    it('중첩 undefined를 제거하고 배열 위치와 Firestore Timestamp는 보존한다', () => {
        const timestamp = Timestamp.now();
        const raw = { prescription: undefined, nested: { optional: undefined, value: 0 }, items: [undefined, { code: undefined }], timestamp };
        expect(withoutUndefined(raw)).toEqual({ nested: { value: 0 }, items: [null, {}], timestamp });
        expect(raw).toHaveProperty('prescription');
    });
    it('전부 정답·전부 미응답·과거 undefined가 포함된 결과를 실제 SDK가 수용한다 (commit 없음)', async () => {
        const app = initializeApp({ projectId: 'demo-local-trust-tests', apiKey: 'local-only', appId: 'local-only' }, 'trust-validation');
        try {
            const db = getFirestore(app);
            const allRight = scoreAssessment(passages, allCorrect, 'right', 'form');
            const allMissing = scoreAssessment(passages, {}, 'missing', 'form');
            const legacy = { ...allMissing, prescription: undefined, wrongAnswers: [{ ...allMissing.wrongAnswers![0], errorCode: undefined }] };
            const batch = writeBatch(db);
            expect(() => batch.set(doc(db, 'users', 'local-student'), { testResult: allRight })).not.toThrow();
            expect(() => batch.set(doc(db, 'users', 'local-student'), { testResult: allMissing })).not.toThrow();
            expect(() => batch.set(doc(db, 'users', 'local-student'), withoutUndefined({ testResult: legacy }))).not.toThrow();
            // 로컬 SDK 검증만 수행한다. batch.commit()을 호출하지 않는다.
        } finally { await deleteApp(app); }
    });
});

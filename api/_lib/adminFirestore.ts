import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/** 서버 전용. 브라우저 코드에서는 이 모듈을 가져오지 않는다. */
export function adminFirestore(projectId: string) {
    const emulator = process.env.FIRESTORE_EMULATOR_HOST;
    if (emulator && (!projectId.startsWith('demo-') || emulator !== '127.0.0.1:8095')) {
        throw new Error('허용되지 않은 검사 환경입니다.');
    }
    const name = `assessment-${projectId}`;
    let app = getApps().find(app => app.name === name);
    if (!app) {
        const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        let credential;
        if (!emulator) {
            if (raw) {
                const account = JSON.parse(raw);
                if (account.project_id !== projectId) throw new Error('서버 프로젝트 설정이 일치하지 않습니다.');
                credential = cert(account);
            } else credential = applicationDefault();
        }
        app = initializeApp({ projectId, ...(credential ? { credential } : {}) }, name);
    }
    return getFirestore(app);
}

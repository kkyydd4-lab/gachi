import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyFirebaseToken } from './_lib/verifyAuth.js';
import { adminFirestore } from './_lib/adminFirestore.js';
import { AssessmentError, executeAssessment, validateRequest } from './_lib/assessmentEngine.js';
export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gachiic';
    const user = await verifyFirebaseToken(req.headers.authorization, projectId);
    if (!user) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try {
        const request = validateRequest(req.body);
        const result = await executeAssessment(adminFirestore(projectId), user.uid, request);
        return res.status(200).json(result);
    } catch (error) {
        if (error instanceof AssessmentError) return res.status(error.status).json({ error: error.message });
        // 자격 증명·학생 답안이 포함될 수 있는 원본 오류를 출력하지 않는다.
        console.error('[assessment] server operation unavailable');
        return res.status(503).json({ error: '평가 서버를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' });
    }
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyFirebaseToken } from './_lib/verifyAuth.js';
import { adminFirestore } from './_lib/adminFirestore.js';
import { ConsultationError, executeConsultation, validateConsultation } from './_lib/consultationEngine.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gachiic';
    const user = await verifyFirebaseToken(req.headers.authorization, projectId);
    if (!user) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try {
        const command = validateConsultation(req.body);
        const result = await executeConsultation(adminFirestore(projectId), user.uid, command);
        return res.status(200).json(result);
    } catch (error) {
        if (error instanceof ConsultationError) return res.status(error.status).json({ error: error.message });
        console.error('[consultation] server operation unavailable');
        return res.status(503).json({ error: '상담 접수를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' });
    }
}

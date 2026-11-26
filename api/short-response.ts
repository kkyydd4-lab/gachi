import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyFirebaseToken } from './_lib/verifyAuth.js';
import { adminFirestore } from './_lib/adminFirestore.js';
import { ShortResponseError, executeShortResponse, validateShortResponse } from './_lib/shortResponseEngine.js';
export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gachiic';
    const user = await verifyFirebaseToken(req.headers.authorization, projectId);
    if (!user) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try {
        const command = validateShortResponse(req.body);
        return res.status(200).json(await executeShortResponse(adminFirestore(projectId), user.uid, command));
    } catch (error) {
        if (error instanceof ShortResponseError) return res.status(error.status).json({ error: error.message });
        console.error('[short-response] server operation unavailable');
        return res.status(503).json({ error: '서술형 기록을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' });
    }
}

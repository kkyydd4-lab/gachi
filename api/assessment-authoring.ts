import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyFirebaseToken } from './_lib/verifyAuth.js';
import { adminFirestore } from './_lib/adminFirestore.js';
import { AuthoringError, executeAuthoring, validateAuthoringCommand } from './_lib/assessmentAuthoringEngine.js';
export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8') > 800000) return res.status(413).json({ error: '가져오는 문항이 너무 큽니다.' });
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gachiic';
    const user = await verifyFirebaseToken(req.headers.authorization, projectId);
    if (!user) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try {
        return res.status(200).json(await executeAuthoring(adminFirestore(projectId), user.uid, validateAuthoringCommand(req.body)));
    } catch (error) {
        if (error instanceof AuthoringError) return res.status(error.status).json({ error: error.message });
        console.error('[assessment-authoring] operation unavailable');
        return res.status(503).json({ error: '문항 등록을 완료하지 못했습니다. 입력 내용은 보존됩니다. 잠시 후 다시 시도해주세요.' });
    }
}

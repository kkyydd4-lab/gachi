import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// 로컬 개발 서버에서 /api/gemini를 처리하는 미들웨어
// (프로덕션에서는 동일 로직이 Vercel 함수 api/gemini.ts로 동작)
function devApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'dev-api-gemini',
    configureServer(server) {
      // 이름에 VITE_를 붙이지 않는 서버 전용 설정만 Node 프로세스에 전달한다.
      for (const key of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_PROJECT_ID', 'GOOGLE_APPLICATION_CREDENTIALS']) {
        if (env[key] && !process.env[key]) process.env[key] = env[key];
      }
      for (const endpoint of ['assessment', 'consultation', 'short-response', 'assessment-authoring'] as const) server.middlewares.use(`/api/${endpoint}`, async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > (endpoint === 'assessment-authoring' ? 800000 : 64 * 1024)) { res.statusCode = 413; res.end(JSON.stringify({ error: '평가 요청이 너무 큽니다.' })); return; }
            chunks.push(chunk as Buffer);
          }
          const { default: handle } = endpoint === 'assessment' ? await import('./api/assessment') : endpoint === 'consultation' ? await import('./api/consultation') : endpoint === 'short-response' ? await import('./api/short-response') : await import('./api/assessment-authoring');
          let code = 200;
          const adapter = {
            setHeader: (name: string, value: string) => res.setHeader(name, value),
            status: (value: number) => { code = value; return adapter; },
            json: (body: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); },
          };
          await handle({ method: req.method, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } as any, adapter as any);
        } catch { res.statusCode = 400; res.end(JSON.stringify({ error: '평가 요청을 확인해주세요.' })); }
      });
      // ai SDK가 읽는 인증 환경변수를 .env에서 전달
      // `vercel env pull`은 민감 변수를 "[SENSITIVE]" 같은 자리표시자로 내려주는데,
      // 이 가짜 값을 그대로 넘기면 정상 OIDC 인증을 덮어써서 게이트웨이 호출이 전부 실패한다.
      const gatewayKey = env.AI_GATEWAY_API_KEY?.trim();
      const isPlaceholder = !gatewayKey || gatewayKey.startsWith('[') || gatewayKey.length < 20;
      if (!isPlaceholder && !process.env.AI_GATEWAY_API_KEY) {
        process.env.AI_GATEWAY_API_KEY = gatewayKey;
      }
      if (env.VERCEL_OIDC_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
        process.env.VERCEL_OIDC_TOKEN = env.VERCEL_OIDC_TOKEN;
      }

      server.middlewares.use('/api/gemini', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        try {
          // 프로덕션과 동일하게 Firebase ID 토큰 검증
          const { verifyFirebaseToken } = await import('./api/_lib/verifyAuth');
          const projectId = env.VITE_FIREBASE_PROJECT_ID || 'gachiic';
          const authed = await verifyFirebaseToken(req.headers.authorization as string | undefined, projectId);
          if (!authed) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: '로그인이 필요합니다.' }));
            return;
          }
          const { checkAccountAccess } = await import('./api/_lib/checkAccountAccess');
          const access = await checkAccountAccess(authed.uid, req.headers.authorization as string | undefined, projectId);
          if (access !== 'ALLOWED') {
            res.statusCode = access === 'DENIED' ? 403 : 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: access === 'DENIED' ? '계정 이용 권한이 없습니다. 교사는 본부 승인 후 이용해주세요.' : '이용 권한을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' }));
            return;
          }

          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const { prompt, options = {}, images = [] } = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');

          if (!prompt) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'prompt is required' }));
            return;
          }

          const { runGeneration, toCleanErrorMessage } = await import('./api/_lib/generate');
          try {
            const result = await runGeneration(prompt, options, images);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (error: any) {
            console.error('[dev api/gemini] generation failed:', error?.message);
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: toCleanErrorMessage(error) }));
          }
        } catch (error: any) {
          console.error('[dev api/gemini] bad request:', error?.message);
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Invalid request body' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), devApiPlugin(env)],
    define: {},
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/analytics'],
            recharts: ['recharts'],
            vendor: ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './setupTests.ts',
    }
  };
});

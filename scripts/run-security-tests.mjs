import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, CI: 'true', FIREBASE_CLI_DISABLE_USAGE: 'true' };
const javaRoot = path.join(root, '.tools', 'java21');
if (existsSync(javaRoot)) {
    const runtime = readdirSync(javaRoot).find(name => existsSync(path.join(javaRoot, name, 'bin', 'java.exe')));
    if (runtime) {
        const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
        env[pathKey] = `${path.join(javaRoot, runtime, 'bin')}${path.delimiter}${env[pathKey] || ''}`;
    }
}
const args = [path.join(root, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
    'emulators:exec', '--only', 'firestore', '--project', 'demo-gachi-security', '--config', 'firebase.security.json',
    'node --import tsx --test --test-concurrency=1 tests/security/firestore.rules.check.mjs tests/security/assessment.server.check.ts tests/security/consultation.server.check.ts tests/security/shortResponse.server.check.ts tests/security/assessmentAuthoring.server.check.ts'];
// 고정된 demo 프로젝트만 사용한다. 기본 운영 프로젝트에는 연결하지 않는다.
const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });

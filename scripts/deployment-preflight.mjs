import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const results = [];
let failures = 0;

function record(name, status, detail = '') {
  results.push({ name, status, detail });
  if (status === 'FAIL') {
    failures += 1;
  }
  const tag = status === 'PASS' ? '[PASS]' : status === 'PENDING' ? '[PENDING]' : '[FAIL]';
  console.log(`${tag} ${name}${detail ? `: ${detail}` : ''}`);
}

// 1. Node.js runtime version
const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
if (nodeMajor >= 22) {
  record('Node.js runtime >= 22', 'PASS', `v${process.versions.node}`);
} else {
  record('Node.js runtime >= 22', 'FAIL', `Found v${process.versions.node}`);
}

// 2. Root workspace dependencies
const hasNodeModules = fs.existsSync(path.join(rootDir, 'node_modules'));
record('Root workspace dependencies', hasNodeModules ? 'PASS' : 'FAIL');

// 3. Prisma client generation
const prismaClientPath = path.join(rootDir, 'server/src/generated/prisma/index.js');
record('Prisma Client generated', fs.existsSync(prismaClientPath) ? 'PASS' : 'FAIL');

// 4. Prisma schema validity
try {
  execSync('npm run db:validate', { cwd: rootDir, stdio: 'pipe' });
  record('Prisma schema validity', 'PASS');
} catch (err) {
  record('Prisma schema validity', 'FAIL', err.message);
}

// 5 & 14. Production build output
const distIndex = path.join(rootDir, 'client/dist/index.html');
const distAssets = path.join(rootDir, 'client/dist/assets');
if (fs.existsSync(distIndex) && fs.existsSync(distAssets)) {
  record('Frontend build output (client/dist)', 'PASS');
} else {
  record('Frontend build output (client/dist)', 'FAIL', 'Run npm run build first');
}

// 6. Required env vars in .env.example
const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
const requiredVars = [
  'DATABASE_URL',
  'DIRECT_URL',
  'WORKER_DATABASE_URL',
  'REDIS_URL',
  'JWT_SECRET',
  'GEMINI_API_KEY',
  'CORS_ORIGIN',
  'VITE_API_URL',
  'VITE_WS_URL',
];
const missingExampleVars = requiredVars.filter((v) => !envExample.includes(`${v}=`));
record(
  'Required variables in .env.example',
  missingExampleVars.length === 0 ? 'PASS' : 'FAIL',
  missingExampleVars.length ? `Missing: ${missingExampleVars.join(', ')}` : 'All present'
);

// 7. Pending external production URLs
const prodApiUrl = process.env.VITE_API_URL || '';
const prodWsUrl = process.env.VITE_WS_URL || '';
if (!prodApiUrl || !prodWsUrl) {
  record(
    'Production service URLs (VITE_API_URL / VITE_WS_URL)',
    'PENDING',
    'Set in Vercel after Render deployment'
  );
} else {
  const validHttps = prodApiUrl.startsWith('https://');
  const validWss = prodWsUrl.startsWith('wss://');
  record(
    'Production service URLs (HTTPS / WSS)',
    validHttps && validWss ? 'PASS' : 'FAIL',
    `API=${prodApiUrl}, WS=${prodWsUrl}`
  );
}

// 8 & 9. Secret leakage & localhost check in client/dist
if (fs.existsSync(distAssets)) {
  const assetFiles = fs.readdirSync(distAssets).filter((f) => f.endsWith('.js'));
  const secretPatterns = [/AIza[0-9A-Za-z_-]{20,}/, /BEGIN PRIVATE KEY/, /JWT_SECRET/, /WORKER_DATABASE_URL/];
  const localhostPattern = /localhost:4000|127\.0\.0\.1:4000/;
  let secretFound = false;
  let localhostFound = false;

  for (const file of assetFiles) {
    const content = fs.readFileSync(path.join(distAssets, file), 'utf8');
    if (secretPatterns.some((re) => re.test(content))) {
      secretFound = true;
    }
    if (localhostPattern.test(content)) {
      localhostFound = true;
    }
  }

  record('No secrets in client/dist bundle', secretFound ? 'FAIL' : 'PASS');
  record('No hardcoded localhost:4000 in client/dist', localhostFound ? 'FAIL' : 'PASS');
}

// 10 & 11. Git .env ignore & tracking
try {
  execSync('git check-ignore -q .env', { cwd: rootDir });
  record('.env ignored by Git', 'PASS');
} catch {
  record('.env ignored by Git', 'FAIL');
}

const trackedEnv = execSync('git ls-files .env', { cwd: rootDir, encoding: 'utf8' }).trim();
record('.env not tracked by Git', trackedEnv === '' ? 'PASS' : 'FAIL');

// 12. Vercel configuration validity
try {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const ok =
    vercelCfg.outputDirectory === 'client/dist' &&
    typeof vercelCfg.buildCommand === 'string' &&
    Array.isArray(vercelCfg.rewrites);
  record('vercel.json configuration', ok ? 'PASS' : 'FAIL');
} catch (err) {
  record('vercel.json configuration', 'FAIL', err.message);
}

// 13. Render configuration validity
try {
  const renderYaml = fs.readFileSync(path.join(rootDir, 'render.yaml'), 'utf8');
  const ok =
    renderYaml.includes('krikbuzz-live-api') &&
    renderYaml.includes('krikbuzz-live-simulator') &&
    renderYaml.includes('krikbuzz-live-outbox') &&
    renderYaml.includes('krikbuzz-live-ai-worker') &&
    renderYaml.includes('/api/ready');
  record('render.yaml configuration', ok ? 'PASS' : 'FAIL');
} catch (err) {
  record('render.yaml configuration', 'FAIL', err.message);
}

// 15 & 16. Package scripts
const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const scriptsOk =
  Boolean(rootPkg.scripts?.start) &&
  Boolean(rootPkg.scripts?.simulator) &&
  Boolean(rootPkg.scripts?.outbox) &&
  Boolean(rootPkg.scripts?.['worker:ai']) &&
  Boolean(rootPkg.scripts?.build);
record('Root start & worker scripts', scriptsOk ? 'PASS' : 'FAIL');

// 17. CORS no-wildcard check
const appJs = fs.readFileSync(path.join(rootDir, 'server/src/app.js'), 'utf8');
record(
  'Strict CORS origin check (no wildcard)',
  appJs.includes('config.corsOrigins.includes(origin)') ? 'PASS' : 'FAIL'
);

// 18. WSS support in frontend
const realtimeCtx = fs.readFileSync(
  path.join(rootDir, 'client/src/context/MatchRealtimeContext.jsx'),
  'utf8'
);
record(
  'Frontend VITE_WS_URL wiring',
  realtimeCtx.includes('VITE_WS_URL') ? 'PASS' : 'FAIL'
);

console.log(`\nPreflight complete: ${results.length} checks, ${failures} failed.`);
if (failures > 0) {
  process.exit(1);
}

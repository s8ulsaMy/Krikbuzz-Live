import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from '../node_modules/ws/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : null;
      srv.close((err) => {
        if (err) return reject(err);
        if (!port) return reject(new Error('Failed to allocate free port'));
        return resolve(port);
      });
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return res;
      }
      lastError = new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || 'unknown error'}`);
}

async function checkHealthEndpoint(url, label) {
  const res = await fetch(url);
  assert.equal(res.status, 200, `${label}: expected HTTP 200, got ${res.status}`);
  const contentType = res.headers.get('content-type') || '';
  assert.ok(
    contentType.includes('application/json'),
    `${label}: expected application/json content-type, got "${contentType}"`
  );
  const body = await res.json();
  assert.deepEqual(body, { status: 'ok' }, `${label}: unexpected body ${JSON.stringify(body)}`);
  console.log(`[PASS] ${label}: HTTP 200, content-type=${contentType}, body=${JSON.stringify(body)}`);
}

function testValidWebSocket(url, label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`${label}: WebSocket handshake timed out`));
    }, 8000);

    ws.once('open', () => {
      clearTimeout(timer);
      console.log(`[PASS] ${label}: WebSocket handshake succeeded (${url})`);
      ws.once('close', () => resolve());
      ws.close(1000, 'smoke test complete');
    });

    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      reject(new Error(`${label}: unexpected HTTP ${res.statusCode} during handshake`));
    });

    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`${label}: WebSocket error: ${err.message}`));
    });
  });
}

function testRejectedWebSocket(url, label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`${label}: rejection timed out`));
    }, 8000);

    ws.once('open', () => {
      clearTimeout(timer);
      ws.close();
      reject(new Error(`${label}: expected rejection, but WebSocket opened`));
    });

    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      if (res.statusCode >= 400 && res.statusCode < 500) {
        console.log(`[PASS] ${label}: rejected with HTTP ${res.statusCode}`);
        resolve();
      } else {
        reject(new Error(`${label}: expected 4xx rejection, got HTTP ${res.statusCode}`));
      }
    });

    ws.once('error', (err) => {
      clearTimeout(timer);
      console.log(`[PASS] ${label}: rejected (${err.message})`);
      resolve();
    });
  });
}

async function stopProcessGroup(child) {
  if (!child || child.exitCode !== null) return;

  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    return;
  }

  const exited = await Promise.race([
    new Promise((resolve) => child.once('exit', () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), 5000)),
  ]);

  if (!exited) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // ignore if already exited
    }
  }
}

async function main() {
  const backendPort = await getFreePort();
  const frontendPort = await getFreePort();

  console.log(`Starting Phase 1 smoke test (backendPort=${backendPort}, frontendPort=${frontendPort})`);

  const logs = [];
  const child = spawn('npm', ['run', 'dev'], {
    cwd: repoRoot,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(backendPort),
      HOST: '127.0.0.1',
      CORS_ORIGIN: `http://127.0.0.1:${frontendPort},http://localhost:${frontendPort}`,
      VITE_PORT: String(frontendPort),
      VITE_BACKEND_URL: `http://127.0.0.1:${backendPort}`,
      SIMULATOR_ENABLED: 'false',
      REDIS_ENABLED: 'false',
      OUTBOX_ENABLED: 'false',
      AI_COMMENTARY_ENABLED: 'false',
    },
  });

  child.stdout.on('data', (chunk) => logs.push(chunk.toString()));
  child.stderr.on('data', (chunk) => logs.push(chunk.toString()));

  try {
    // Wait for both backend and frontend to become ready
    await waitForHttp(`http://127.0.0.1:${backendPort}/api/health`);
    await waitForHttp(`http://127.0.0.1:${frontendPort}/`);

    // Part C: HTTP tests (direct backend + Vite proxy)
    await checkHealthEndpoint(`http://127.0.0.1:${backendPort}/api/health`, 'Direct backend /api/health');
    await checkHealthEndpoint(`http://127.0.0.1:${frontendPort}/api/health`, 'Vite proxy /api/health');

    // Part D: WebSocket tests (direct backend + Vite proxy)
    await testValidWebSocket(
      `ws://127.0.0.1:${backendPort}/ws?matchId=demo&since=0`,
      'Direct WebSocket valid handshake'
    );
    await testValidWebSocket(
      `ws://127.0.0.1:${frontendPort}/ws?matchId=demo&since=0`,
      'Vite proxy WebSocket valid handshake'
    );

    // Invalid WebSocket query parameters
    const invalidCases = [
      { query: 'since=0', label: 'Reject missing matchId' },
      { query: 'matchId=&since=0', label: 'Reject empty matchId' },
      { query: 'matchId=demo&since=-1', label: 'Reject negative since' },
      { query: 'matchId=demo&since=abc', label: 'Reject non-numeric since' },
      { query: 'matchId=demo&since=1.5', label: 'Reject invalid since format (1.5)' },
    ];

    for (const testCase of invalidCases) {
      await testRejectedWebSocket(
        `ws://127.0.0.1:${backendPort}/ws?${testCase.query}`,
        testCase.label
      );
    }

    console.log('All Phase 1 smoke tests passed.');
  } catch (err) {
    console.error('Smoke test failed:', err.message);
    if (logs.length > 0) {
      console.error('--- Process output ---');
      console.error(logs.slice(-30).join(''));
    }
    process.exitCode = 1;
  } finally {
    await stopProcessGroup(child);
  }
}

await main();

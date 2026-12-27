import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

if (!process.env.ENV_FILE) {
  process.env.ENV_FILE = '.env.selfhost';
}

const selfhostEnvPath = path.resolve(repoRoot, process.env.ENV_FILE);
if (!fs.existsSync(selfhostEnvPath)) {
  console.error(`Missing self-host environment file: ${process.env.ENV_FILE}`);
  process.exit(1);
}

const clientIndexPath = path.join(repoRoot, 'client', 'dist', 'index.html');
if (!fs.existsSync(clientIndexPath)) {
  console.error('Missing client/dist/index.html. Run "npm run build" first.');
  process.exit(1);
}

const { env } = await import('../server/src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../server/src/config/prisma.js');
const { createServer } = await import('../server/src/server.js');
const { startOutboxWorker } = await import('../server/src/workers/outbox.worker.js');
const { startCommentaryWorker } = await import('../server/src/ai/commentary/commentary.worker.js');
const { startSimulatorWorker } = await import('../server/src/simulator/simulator.worker.js');
const { DEFAULT_SIMULATOR_LOCK_ID } = await import('../server/src/simulator/simulator.lock.js');

async function verifyOllamaReady() {
  const tagsUrl = `${env.OLLAMA_BASE_URL.replace(/\/$/, '')}/api/tags`;
  const res = await fetch(tagsUrl, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    throw new Error(`Ollama healthcheck failed with HTTP ${res.status}`);
  }
  const data = await res.json();
  const models = Array.isArray(data?.models) ? data.models : [];
  const hasModel = models.some((m) => m?.name === env.OLLAMA_MODEL || m?.model === env.OLLAMA_MODEL);
  if (!hasModel) {
    throw new Error(`Configured Ollama model "${env.OLLAMA_MODEL}" is not pulled locally`);
  }

  // Pre-warm the model so initial ball deliveries do not stall on cold load
  const warmUrl = `${env.OLLAMA_BASE_URL.replace(/\/$/, '')}/api/generate`;
  const warmRes = await fetch(warmUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OLLAMA_MODEL,
      prompt: 'hi',
      stream: false,
      keep_alive: env.OLLAMA_KEEP_ALIVE,
      options: { num_predict: 1 },
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!warmRes.ok) {
    throw new Error(`Ollama warm-up failed with HTTP ${warmRes.status}`);
  }
}

async function main() {
  const prisma = await connectDatabase();
  await prisma.$queryRaw`SELECT 1`;
  const demoMatch = await prisma.match.findUnique({ where: { id: env.SIMULATOR_MATCH_ID }, select: { id: true } });
  if (!demoMatch) {
    throw new Error(`Required match "${env.SIMULATOR_MATCH_ID}" not found in local PostgreSQL`);
  }

  if (env.AI_PROVIDER === 'ollama') {
    await verifyOllamaReady();
  }

  const server = createServer(env);
  await server.start();

  const outboxWorker = await startOutboxWorker({
    connectionString: env.WORKER_DATABASE_URL || env.DIRECT_URL || env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    pollIntervalMs: env.OUTBOX_POLL_INTERVAL_MS,
    maxAttempts: env.OUTBOX_MAX_ATTEMPTS,
    lockKey: env.OUTBOX_LOCK_KEY,
    disconnectOnStop: false,
    logger: server.logger,
  });

  const commentaryWorker = await startCommentaryWorker({
    enabled: env.AI_COMMENTARY_ENABLED,
    matchId: env.SIMULATOR_MATCH_ID,
    concurrency: env.AI_COMMENTARY_CONCURRENCY,
    pollMs: env.AI_COMMENTARY_POLL_MS,
    maxAttempts: env.AI_COMMENTARY_MAX_ATTEMPTS,
    retryBaseMs: env.AI_COMMENTARY_RETRY_BASE_MS,
    maxDelayMs: env.AI_COMMENTARY_MAX_DELAY_MS,
    disconnectOnStop: false,
    logger: server.logger,
  });

  const simWorker = await startSimulatorWorker({
    matchId: env.SIMULATOR_MATCH_ID,
    intervalMs: env.SIMULATOR_INTERVAL_MS,
    lockId: DEFAULT_SIMULATOR_LOCK_ID,
    connectionString: env.WORKER_DATABASE_URL || env.DIRECT_URL || env.DATABASE_URL,
    enabled: env.SIMULATOR_ENABLED,
    disconnectOnStop: false,
    logger: server.logger,
  });

  if (env.SIMULATOR_ENABLED && !simWorker.acquired) {
    throw new Error('Another simulator producer already holds the advisory lock; refusing duplicate startup');
  }

  server.logger.info('Krikbuzz Live self-host runtime ready', {
    host: env.HOST,
    port: env.PORT,
    aiProvider: env.AI_PROVIDER,
    ollamaModel: env.AI_PROVIDER === 'ollama' ? env.OLLAMA_MODEL : undefined,
    simulatorMatchId: env.SIMULATOR_MATCH_ID,
    serveClientDist: env.serveClientDist,
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.logger.info(`Self-host shutting down (${signal})...`);
    try {
      await simWorker.stop(signal);
      await commentaryWorker.stop(signal);
      await outboxWorker.stop(signal);
      await server.shutdown(signal);
      await disconnectDatabase();
      process.exit(0);
    } catch (err) {
      server.logger.error('Self-host shutdown failed', { message: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(async (err) => {
  console.error('Self-host startup failed:', err.message);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});

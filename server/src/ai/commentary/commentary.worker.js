import { env } from '../../config/env.js';
import { connectDatabase, disconnectDatabase } from '../../config/prisma.js';
import { createLogger } from '../../utils/logger.js';
import { createAiProvider } from '../provider.factory.js';
import { createCommentaryService } from './commentary.service.js';

export async function startCommentaryWorker({
  enabled = env.AI_COMMENTARY_ENABLED,
  concurrency = env.AI_COMMENTARY_CONCURRENCY,
  pollMs = env.AI_COMMENTARY_POLL_MS,
  maxAttempts = env.AI_COMMENTARY_MAX_ATTEMPTS,
  retryBaseMs = env.AI_COMMENTARY_RETRY_BASE_MS,
  maxDelayMs = env.AI_COMMENTARY_MAX_DELAY_MS,
  matchId = null,
  provider = null,
  disconnectOnStop = true,
  logger = createLogger(env.LOG_LEVEL),
} = {}) {
  if (!enabled) {
    logger.info('Commentary worker disabled via AI_COMMENTARY_ENABLED=false; exiting cleanly');
    return { started: false, stop: async () => {} };
  }

  await connectDatabase();

  const resolvedAi = provider
    ? {
        provider,
        providerName: env.AI_PROVIDER || 'custom',
        modelName: env.AI_PROVIDER === 'ollama' ? env.OLLAMA_MODEL : env.GEMINI_MODEL,
      }
    : createAiProvider(env, { maxConcurrency: concurrency, logger });

  const commentaryService = createCommentaryService({
    provider: resolvedAi.provider,
    providerName: resolvedAi.providerName,
    modelName: resolvedAi.modelName,
    maxAttempts,
    retryBaseMs,
    maxDelayMs,
    logger,
  });

  logger.info('AI commentary worker started', {
    provider: resolvedAi.providerName,
    model: resolvedAi.modelName,
    concurrency,
    pollMs,
  });

  let stopped = false;
  let timer = null;
  let inFlight = null;

  const scheduleNext = (delayMs) => {
    if (stopped) return;
    timer = setTimeout(pollOnce, Math.max(0, delayMs));
    timer.unref?.();
  };

  const pollOnce = async () => {
    if (stopped || inFlight) return;
    const start = Date.now();
    inFlight = (async () => {
      try {
        const res = await commentaryService.runBatchOnce({ concurrency, matchId });
        return res.claimed >= concurrency ? 0 : Math.max(0, pollMs - (Date.now() - start));
      } catch (err) {
        logger.error('Commentary worker poll cycle failed', { message: err.message });
        return pollMs;
      } finally {
        inFlight = null;
      }
    })();

    const nextDelay = await inFlight;
    if (!stopped) {
      scheduleNext(nextDelay);
    }
  };

  scheduleNext(0);

  const stop = async (signal = 'STOP') => {
    if (stopped) return;
    stopped = true;
    logger.info(`Stopping commentary worker (${signal})...`);
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlight) {
      await inFlight;
    }
    if (disconnectOnStop) {
      await disconnectDatabase();
    }
    logger.info('Commentary worker stopped cleanly');
  };

  return {
    started: true,
    commentaryService,
    stop,
  };
}

const isDirectExecution = process.argv[1]?.endsWith('commentary.worker.js');
if (isDirectExecution) {
  let worker = null;

  const handleSignal = async (signal) => {
    try {
      if (worker) {
        await worker.stop(signal);
      }
      process.exit(0);
    } catch {
      process.exit(1);
    }
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  try {
    worker = await startCommentaryWorker();
    if (!worker.started) {
      process.exit(0);
    }
  } catch (err) {
    console.error('Commentary worker failed to start:', err.message);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
  }
}

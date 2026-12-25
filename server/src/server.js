import http from 'node:http';
import { createApp } from './app.js';
import { createLogger } from './utils/logger.js';
import { attachWebSocketServer } from './websocket/wsServer.js';
import { checkDatabaseHealth, disconnectDatabase } from './config/prisma.js';
import { createChatRateLimiter } from './rate-limit/chat-rate-limit.js';
import { createGeminiProvider } from './ai/gemini.provider.js';
import { createModerationService } from './ai/moderation.service.js';
import { createChatService } from './chat/chat.service.js';
import { createAskMatchService } from './ai/ask-match/ask-match.service.js';

export function createServer(config, overrides = {}) {
  const logger = createLogger(config.LOG_LEVEL);

  const rateLimiter =
    overrides.rateLimiter ??
    createChatRateLimiter({
      redisUrl: config.REDIS_URL,
      maxRequests: config.CHAT_RATE_LIMIT_MAX,
      windowMs: config.CHAT_RATE_LIMIT_WINDOW_MS,
      enabled: config.REDIS_ENABLED,
      logger,
    });

  const aiProvider =
    overrides.aiProvider ??
    createGeminiProvider({
      apiKey: config.GEMINI_API_KEY,
      model: config.GEMINI_MODEL,
      timeoutMs: config.AI_REQUEST_TIMEOUT_MS,
      maxConcurrency: config.AI_MAX_CONCURRENCY,
      logger,
    });

  const moderationService =
    overrides.moderationService ??
    createModerationService({
      provider: aiProvider,
      enabled: config.AI_MODERATION_ENABLED,
      logger,
    });

  const askMatchRateLimiter =
    overrides.askMatchRateLimiter ??
    (config.REDIS_ENABLED
      ? createChatRateLimiter({
          redisUrl: config.REDIS_URL,
          maxRequests: config.ASK_MATCH_RATE_LIMIT_MAX,
          windowMs: config.ASK_MATCH_RATE_LIMIT_WINDOW_MS,
          enabled: config.REDIS_ENABLED,
          logger,
        })
      : null);

  const chatService =
    overrides.chatService ??
    createChatService({
      rateLimiter,
      moderationService,
    });

  const askMatchService =
    overrides.askMatchService ??
    createAskMatchService({
      provider: aiProvider,
      rateLimiter: askMatchRateLimiter,
      logger,
    });

  const checkReadiness =
    overrides.checkReadiness ??
    (async () => {
      const db = await checkDatabaseHealth();
      let redis = { status: 'disabled' };
      if (config.REDIS_ENABLED) {
        redis = await rateLimiter.checkHealth();
      }
      const ready = db.status === 'ok' && (!config.REDIS_ENABLED || redis.status === 'ok');
      return {
        ready,
        checks: {
          database: db.status,
          redis: redis.status,
        },
      };
    });

  const app = createApp(config, logger, { chatService, askMatchService, checkReadiness });
  const httpServer = http.createServer(app);

  const wsManager = attachWebSocketServer(httpServer, {
    logger,
    heartbeatIntervalMs: config.WS_HEARTBEAT_INTERVAL_MS,
    maxBufferedBytes: config.WS_MAX_BUFFERED_BYTES,
    redisUrl: config.REDIS_URL,
    redisEnabled: config.REDIS_ENABLED,
    hasDatabase: Boolean(config.DATABASE_URL),
  });

  let isShuttingDown = false;

  const start = async () => {
    await rateLimiter.connect();
    if (askMatchRateLimiter) {
      await askMatchRateLimiter.connect();
    }
    await wsManager.start();
    return new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(config.PORT, config.HOST, () => {
        httpServer.off('error', reject);
        const address = httpServer.address();
        const port = typeof address === 'object' && address ? address.port : config.PORT;
        logger.info(`Krikbuzz Live server listening on http://${config.HOST}:${port}`, {
          env: config.NODE_ENV,
          wsPath: '/ws',
        });
        resolve({ port, address });
      });
    });
  };

  const shutdown = async (signal = 'SIGTERM') => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`Received ${signal}, shutting down gracefully...`);

    try {
      await wsManager.close();
      await rateLimiter.close();
      if (askMatchRateLimiter) {
        await askMatchRateLimiter.close();
      }
      await new Promise((resolve, reject) => {
        httpServer.close((err) => {
          if (err) return reject(err);
          return resolve();
        });
      });
      await disconnectDatabase();
      logger.info('Server shutdown complete');
    } catch (err) {
      logger.error('Error during server shutdown', { message: err.message });
      throw err;
    }
  };

  return {
    app,
    httpServer,
    wsManager,
    rateLimiter,
    chatService,
    logger,
    start,
    shutdown,
  };
}

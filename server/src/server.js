import http from 'node:http';
import { createApp } from './app.js';
import { createLogger } from './utils/logger.js';
import { attachWebSocketServer } from './websocket/wsServer.js';
import { disconnectDatabase } from './config/prisma.js';

export function createServer(config) {
  const logger = createLogger(config.LOG_LEVEL);
  const app = createApp(config, logger);
  const httpServer = http.createServer(app);

  const wsManager = attachWebSocketServer(httpServer, {
    logger,
    heartbeatIntervalMs: config.WS_HEARTBEAT_INTERVAL_MS,
  });

  let isShuttingDown = false;

  const start = () =>
    new Promise((resolve, reject) => {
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

  const shutdown = async (signal = 'SIGTERM') => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`Received ${signal}, shutting down gracefully...`);

    try {
      await wsManager.close();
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
    logger,
    start,
    shutdown,
  };
}

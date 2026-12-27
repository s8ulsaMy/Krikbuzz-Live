import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createApiRoutes } from './routes/index.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createLogger } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, '../..', 'client/dist');

export function createApp(config, logger = createLogger(config.LOG_LEVEL), deps = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const host = req.headers.host;
      const isAllowedConfigured = !origin || config.corsOrigins.includes(origin);
      const isSameOrigin =
        Boolean(config.allowSameOriginCors && origin && host) &&
        (origin === `https://${host}` || origin === `http://${host}`);

      if (isAllowedConfigured || isSameOrigin) {
        return callback(null, { origin: true, credentials: true });
      }
      const err = new Error('Origin not allowed by CORS');
      err.statusCode = 403;
      return callback(err);
    })
  );

  app.use(express.json({ limit: config.JSON_BODY_LIMIT }));

  if (config.NODE_ENV !== 'test') {
    app.use(createRequestLogger(logger));
  }

  app.use('/api', createApiRoutes(deps));

  if (config.serveClientDist) {
    const indexHtmlPath = path.join(clientDistDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(clientDistDir, { index: false }));
      app.get('*', (req, res, next) => {
        if (
          req.path === '/api' ||
          req.path.startsWith('/api/') ||
          req.path === '/ws' ||
          req.path.startsWith('/ws/')
        ) {
          return next();
        }
        return res.sendFile(indexHtmlPath);
      });
    } else {
      logger.warn('SERVE_CLIENT_DIST enabled but client/dist/index.html not found', {
        clientDistDir,
      });
    }
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, config.NODE_ENV === 'production'));

  return app;
}

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createApiRoutes } from './routes/index.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createLogger } from './utils/logger.js';

export function createApp(config, logger = createLogger(config.LOG_LEVEL), deps = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        const err = new Error('Origin not allowed by CORS');
        err.statusCode = 403;
        return callback(err);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: config.JSON_BODY_LIMIT }));

  if (config.NODE_ENV !== 'test') {
    app.use(createRequestLogger(logger));
  }

  app.use('/api', createApiRoutes(deps));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, config.NODE_ENV === 'production'));

  return app;
}

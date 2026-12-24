export function createErrorHandler(logger, isProduction = false) {
  return (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Malformed JSON request body',
      });
    }

    const isPrismaError = typeof err?.code === 'string' && err.code.startsWith('P');
    const statusCode = isPrismaError ? 500 : err.statusCode || err.status || 500;
    const message =
      statusCode >= 500 && (isProduction || isPrismaError)
        ? 'Internal Server Error'
        : err.message || 'Internal Server Error';

    logger.error('Request error', {
      method: req.method,
      path: req.originalUrl,
      statusCode,
      message: isPrismaError ? `Database error (${err.code})` : err.message,
    });

    if (err?.retryAfterSeconds !== undefined) {
      res.set('Retry-After', String(err.retryAfterSeconds));
    }

    if (err?.errorCode && statusCode === 422) {
      logger.warn('Request rejected by policy', {
        method: req.method,
        path: req.originalUrl,
        statusCode,
        code: err.errorCode,
      });
      return res.status(422).json({
        error: {
          code: err.errorCode,
          message,
        },
      });
    }

    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Internal Server Error' : err.name || 'Request Error',
      message,
    });
  };
}

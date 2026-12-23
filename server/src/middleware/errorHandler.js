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

    const statusCode = err.statusCode || err.status || 500;
    const message =
      statusCode >= 500 && isProduction ? 'Internal Server Error' : err.message || 'Internal Server Error';

    logger.error('Request error', {
      method: req.method,
      path: req.originalUrl,
      statusCode,
      message: err.message,
    });

    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Internal Server Error' : err.name || 'Request Error',
      message,
    });
  };
}

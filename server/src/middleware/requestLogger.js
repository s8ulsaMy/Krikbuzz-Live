export function createRequestLogger(logger) {
  return (req, res, next) => {
    const start = performance.now();

    res.on('finish', () => {
      const durationMs = Math.round(performance.now() - start);
      logger.info(`${req.method} ${req.originalUrl}`, {
        status: res.statusCode,
        durationMs,
      });
    });

    next();
  };
}

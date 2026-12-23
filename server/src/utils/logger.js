const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export function createLogger(level = 'info') {
  const threshold = LEVELS[level] ?? LEVELS.info;

  const log = (lvl, message, meta) => {
    if (LEVELS[lvl] < threshold) return;
    const timestamp = new Date().toISOString();
    const prefix = `[${timestamp}] [${lvl.toUpperCase()}]`;
    const output = meta ? `${prefix} ${message} ${JSON.stringify(meta)}` : `${prefix} ${message}`;

    if (lvl === 'error') {
      console.error(output);
    } else if (lvl === 'warn') {
      console.warn(output);
    } else {
      console.log(output);
    }
  };

  return {
    debug: (message, meta) => log('debug', message, meta),
    info: (message, meta) => log('info', message, meta),
    warn: (message, meta) => log('warn', message, meta),
    error: (message, meta) => log('error', message, meta),
  };
}

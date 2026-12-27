function createConcurrencyLimiter(maxConcurrency) {
  let active = 0;
  const queue = [];

  const acquire = () =>
    new Promise((resolve) => {
      if (active < maxConcurrency) {
        active += 1;
        resolve();
      } else {
        queue.push(resolve);
      }
    });

  const release = () => {
    active = Math.max(0, active - 1);
    const next = queue.shift();
    if (next) {
      active += 1;
      next();
    }
  };

  return async (fn) => {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

function isTransientError(err) {
  const status = err?.status ?? err?.statusCode;
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  return (
    status >= 500 ||
    err?.name === 'AbortError' ||
    err?.code === 'ECONNRESET' ||
    err?.code === 'UND_ERR_SOCKET'
  );
}

export function createOllamaProvider({
  baseUrl = 'http://127.0.0.1:11434',
  model = 'qwen2.5:3b-instruct-q4_K_M',
  timeoutMs = 15000,
  maxConcurrency = 1,
  numCtx = 1024,
  keepAlive = '30m',
  fetchImpl = fetch,
  logger,
} = {}) {
  const cleanBaseUrl = String(baseUrl || '').replace(/\/$/, '');
  const runLimited = createConcurrencyLimiter(maxConcurrency);

  const isConfigured = () => Boolean(cleanBaseUrl && model);

  const generateStructuredJson = async ({ systemInstruction, input, schema }) => {
    if (!isConfigured()) {
      const err = new Error('Ollama baseUrl or model is not configured');
      err.code = 'AI_NOT_CONFIGURED';
      throw err;
    }

    return runLimited(async () => {
      let lastError;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await fetchImpl(`${cleanBaseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              model,
              stream: false,
              format: schema,
              keep_alive: keepAlive,
              options: {
                temperature: 0.1,
                num_ctx: numCtx,
                num_predict: 120,
              },
              messages: [
                { role: 'system', content: systemInstruction },
                { role: 'user', content: input },
              ],
            }),
          });
          clearTimeout(timer);

          if (!response.ok) {
            const err = new Error(`Ollama returned HTTP ${response.status}`);
            err.status = response.status;
            err.code = response.status === 404 ? 'MODEL_NOT_FOUND' : 'AI_PROVIDER_ERROR';
            throw err;
          }

          const data = await response.json();
          const text = data?.message?.content;
          if (!text || typeof text !== 'string') {
            throw new Error('Empty structured output from Ollama');
          }

          return JSON.parse(text);
        } catch (err) {
          clearTimeout(timer);
          if (err?.name === 'AbortError') {
            err.code = 'AI_TIMEOUT';
          }
          lastError = err;
          logger?.warn('Ollama request attempt failed', {
            attempt,
            code: err?.code || err?.name || 'AI_ERROR',
            status: err?.status || err?.statusCode,
          });

          if (attempt < 2 && isTransientError(err)) {
            continue;
          }
          break;
        }
      }

      throw lastError;
    });
  };

  return {
    isConfigured,
    generateStructuredJson,
  };
}

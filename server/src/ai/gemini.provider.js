import { getGeminiClient } from './ai.client.js';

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
  if (status === 400 || status === 401 || status === 403 || status === 429) {
    return false;
  }
  return status >= 500 || err?.name === 'AbortError' || err?.code === 'ECONNRESET';
}

export function createGeminiProvider({
  apiKey,
  model = 'gemini-helium',
  timeoutMs = 5000,
  maxConcurrency = 10,
  logger,
}) {
  const runLimited = createConcurrencyLimiter(maxConcurrency);

  const generateStructuredJson = async ({ systemInstruction, input, schema }) => {
    const client = getGeminiClient(apiKey);
    if (!client) {
      const err = new Error('Gemini API key is not configured');
      err.code = 'AI_NOT_CONFIGURED';
      throw err;
    }

    return runLimited(async () => {
      let lastError;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await client.interactions.create(
            {
              model,
              system_instruction: systemInstruction,
              input,
              store: false,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema,
              },
            },
            { signal: controller.signal }
          );
          clearTimeout(timer);

          const text = response?.output_text;
          if (!text || typeof text !== 'string') {
            throw new Error('Empty structured output from Gemini');
          }

          return JSON.parse(text);
        } catch (err) {
          clearTimeout(timer);
          lastError = err;
          logger?.warn('Gemini request attempt failed', {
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
    isConfigured: () => Boolean(getGeminiClient(apiKey)),
    generateStructuredJson,
  };
}

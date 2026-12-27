import { createGeminiProvider } from './gemini.provider.js';
import { createOllamaProvider } from './ollama.provider.js';

export function createAiProvider(config, { maxConcurrency = null, timeoutMs = null, logger } = {}) {
  const providerChoice = config.AI_PROVIDER || 'gemini';

  if (providerChoice === 'ollama') {
    const provider = createOllamaProvider({
      baseUrl: config.OLLAMA_BASE_URL,
      model: config.OLLAMA_MODEL,
      timeoutMs: timeoutMs ?? config.OLLAMA_TIMEOUT_MS,
      maxConcurrency: maxConcurrency ?? config.OLLAMA_MAX_CONCURRENCY,
      numCtx: config.OLLAMA_NUM_CTX,
      keepAlive: config.OLLAMA_KEEP_ALIVE,
      logger,
    });

    return {
      provider,
      providerName: 'ollama',
      modelName: config.OLLAMA_MODEL,
    };
  }

  const provider = createGeminiProvider({
    apiKey: config.GEMINI_API_KEY,
    model: config.GEMINI_MODEL,
    timeoutMs: timeoutMs ?? config.AI_REQUEST_TIMEOUT_MS,
    maxConcurrency: maxConcurrency ?? config.AI_MAX_CONCURRENCY,
    logger,
  });

  return {
    provider,
    providerName: 'gemini',
    modelName: config.GEMINI_MODEL,
  };
}

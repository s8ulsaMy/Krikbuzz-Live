import { GoogleGenAI } from '@google/genai';

let cachedClient = null;
let cachedApiKey = null;

export function getGeminiClient(apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || apiKey.startsWith('replace-with')) {
    return null;
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }

  return cachedClient;
}

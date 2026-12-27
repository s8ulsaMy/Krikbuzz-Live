import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { createOllamaProvider } from '../../src/ai/ollama.provider.js';
import { createAiProvider } from '../../src/ai/provider.factory.js';

describe('Stage 2 Unit: Ollama Provider & AI Provider Factory', () => {
  it('parses structured JSON output from local Ollama /api/chat', async () => {
    const provider = createOllamaProvider({
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:3b-instruct-q4_K_M',
      fetchImpl: async (url, init) => {
        assert.equal(url, 'http://127.0.0.1:11434/api/chat');
        const body = JSON.parse(init.body);
        assert.equal(body.model, 'qwen2.5:3b-instruct-q4_K_M');
        assert.equal(body.stream, false);
        assert.ok(body.format);
        return new Response(
          JSON.stringify({
            message: { content: JSON.stringify({ allowed: true, category: 'none', confidence: 0.99 }) },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    assert.equal(provider.isConfigured(), true);
    const out = await provider.generateStructuredJson({
      systemInstruction: 'sys',
      input: 'hello',
      schema: { type: 'object' },
    });
    assert.deepEqual(out, { allowed: true, category: 'none', confidence: 0.99 });
  });

  it('retries once on transient 503 and rejects malformed JSON', async () => {
    let calls = 0;
    const retryProvider = createOllamaProvider({
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('busy', { status: 503 });
        }
        return new Response(
          JSON.stringify({ message: { content: JSON.stringify({ commentary: 'Dot ball.' }) } }),
          { status: 200 }
        );
      },
    });

    const ok = await retryProvider.generateStructuredJson({
      systemInstruction: 'sys',
      input: 'ball',
      schema: { type: 'object' },
    });
    assert.equal(calls, 2);
    assert.equal(ok.commentary, 'Dot ball.');

    const badJsonProvider = createOllamaProvider({
      fetchImpl: async () =>
        new Response(JSON.stringify({ message: { content: 'not-json' } }), { status: 200 }),
    });
    await assert.rejects(
      () =>
        badJsonProvider.generateStructuredJson({
          systemInstruction: 'sys',
          input: 'ball',
          schema: { type: 'object' },
        }),
      SyntaxError
    );
  });

  it('selects Ollama or Gemini cleanly via createAiProvider', () => {
    const ollamaCfg = parseEnv({
      NODE_ENV: 'test',
      AI_PROVIDER: 'ollama',
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'qwen2.5:3b-instruct-q4_K_M',
    });
    const ollamaFactory = createAiProvider(ollamaCfg);
    assert.equal(ollamaFactory.providerName, 'ollama');
    assert.equal(ollamaFactory.modelName, 'qwen2.5:3b-instruct-q4_K_M');

    const geminiCfg = parseEnv({
      NODE_ENV: 'test',
      AI_PROVIDER: 'gemini',
      GEMINI_MODEL: 'gemini-2.5-flash',
    });
    const geminiFactory = createAiProvider(geminiCfg);
    assert.equal(geminiFactory.providerName, 'gemini');
    assert.equal(geminiFactory.modelName, 'gemini-2.5-flash');
  });
});

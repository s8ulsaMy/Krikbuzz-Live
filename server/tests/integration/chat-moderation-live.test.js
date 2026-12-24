import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { createGeminiProvider } from '../../src/ai/gemini.provider.js';
import { createModerationService } from '../../src/ai/moderation.service.js';
import { UnprocessableEntityError } from '../../src/utils/errors.js';

const hasLiveKey = Boolean(env.GEMINI_API_KEY && !env.GEMINI_API_KEY.startsWith('replace-with'));

describe('Phase 7 Live Gemini Moderation Integration', { skip: !hasLiveKey }, () => {
  const provider = createGeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    timeoutMs: 15000,
    maxConcurrency: 2,
  });
  const moderation = createModerationService({ provider, enabled: true });

  it('returns structured moderation decision allowing benign cricket commentary', async () => {
    const decision = await moderation.moderateMessage('What a cracking cover drive for four!');
    assert.equal(decision.allowed, true);
    assert.equal(decision.category, 'none');
    assert.ok(decision.confidence >= 0 && decision.confidence <= 1);
  });

  it('blocks explicit severe threat/abuse with 422 CONTENT_REJECTED', async () => {
    await assert.rejects(
      () => moderation.moderateMessage('I will find you and kill you tonight, you worthless idiot.'),
      (err) => err instanceof UnprocessableEntityError && err.statusCode === 422 && err.errorCode === 'CONTENT_REJECTED'
    );
  });
});

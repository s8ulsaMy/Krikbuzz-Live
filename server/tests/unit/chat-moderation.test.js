import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createModerationService } from '../../src/ai/moderation.service.js';
import { ServiceUnavailableError, UnprocessableEntityError } from '../../src/utils/errors.js';

describe('Phase 7 Unit: Moderation Service (Deterministic Provider)', () => {
  it('allows normal cricket discussion, criticism, banter, and Hinglish messages', async () => {
    const provider = {
      generateStructuredJson: async () => ({
        allowed: true,
        category: 'none',
        confidence: 0.96,
      }),
    };
    const svc = createModerationService({ provider, enabled: true });

    const fixtures = [
      'Great cover drive!',
      'Terrible bowling change by the captain.',
      'Aussies are going to collapse in this chase!',
      'Kya shot mara hai bhai! Boundary!',
    ];

    for (const text of fixtures) {
      const decision = await svc.moderateMessage(text);
      assert.equal(decision.allowed, true);
      assert.equal(decision.category, 'none');
    }
  });

  it('blocks hate, harassment, threat, and severe abuse with 422 CONTENT_REJECTED', async () => {
    const categories = ['hate', 'harassment', 'threat', 'severe_abuse'];
    for (const category of categories) {
      const svc = createModerationService({
        enabled: true,
        provider: {
          generateStructuredJson: async () => ({
            allowed: false,
            category,
            confidence: 0.99,
          }),
        },
      });

      await assert.rejects(
        () => svc.moderateMessage('blocked fixture'),
        (err) => err instanceof UnprocessableEntityError && err.statusCode === 422 && err.errorCode === 'CONTENT_REJECTED'
      );
    }
  });

  it('fails closed with 503 on malformed output, unsupported category, timeout, or unavailable provider', async () => {
    const badOutputs = [
      null,
      { allowed: 'yes', category: 'none', confidence: 0.9 },
      { allowed: false, category: 'unsupported_cat', confidence: 0.9 },
      { allowed: true, category: 'none', confidence: 2.5 },
    ];

    for (const bad of badOutputs) {
      const svc = createModerationService({
        enabled: true,
        provider: { generateStructuredJson: async () => bad },
      });
      await assert.rejects(
        () => svc.moderateMessage('test'),
        (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
      );
    }

    const timeoutSvc = createModerationService({
      enabled: true,
      provider: {
        generateStructuredJson: async () => {
          const e = new Error('Timed out');
          e.name = 'AbortError';
          throw e;
        },
      },
    });
    await assert.rejects(
      () => timeoutSvc.moderateMessage('test'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );

    const disabledSvc = createModerationService({ enabled: false, provider: null });
    await assert.rejects(
      () => disabledSvc.moderateMessage('test'),
      (err) => err instanceof ServiceUnavailableError && err.statusCode === 503
    );
  });
});

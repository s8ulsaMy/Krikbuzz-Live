import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  commentaryOutputSchema,
  validateCommentaryAgainstDelivery,
} from '../../src/ai/commentary/commentary.schema.js';

describe('Phase 8 Unit: Commentary Output Validation', () => {
  const fourRunDelivery = {
    overNumber: 2,
    deliveryNumber: 3,
    batterRuns: 4,
    extraRuns: 0,
    totalRuns: 4,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
  };

  it('accepts valid single-line delivery-grounded commentary', () => {
    const parsed = commentaryOutputSchema.parse({
      commentary: 'Four runs from the delivery! A boundary for the batting side.',
    });
    assert.equal(validateCommentaryAgainstDelivery(parsed.commentary, fourRunDelivery), true);
  });

  it('rejects empty, multiline, >180-char, markdown, and URL responses', () => {
    assert.throws(() => commentaryOutputSchema.parse({ commentary: '   ' }));
    assert.throws(() => commentaryOutputSchema.parse({ commentary: 'Line 1\nLine 2' }));
    assert.throws(() => commentaryOutputSchema.parse({ commentary: 'a'.repeat(181) }));
    assert.throws(() => commentaryOutputSchema.parse({ commentary: '**Four runs!**' }));
    assert.throws(() => commentaryOutputSchema.parse({ commentary: 'Check https://example.com' }));
  });

  it('rejects invented statistics, unsupported boundaries, and ungrounded wickets', () => {
    assert.throws(() =>
      validateCommentaryAgainstDelivery('Total moves to 150 runs now!', fourRunDelivery)
    );
    assert.throws(() =>
      validateCommentaryAgainstDelivery('Wicket! The batter is bowled!', fourRunDelivery)
    );
    assert.throws(() =>
      validateCommentaryAgainstDelivery('Six runs over the ropes!', fourRunDelivery)
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deterministicClassifyQuestion } from '../../src/ai/ask-match/question-classifier.js';
import { validateAndRenderAnswerTemplate } from '../../src/ai/ask-match/ask-match.schema.js';

describe('Phase 8 Unit: Ask the Match Classifier & Grounded Template Validation', () => {
  it('classifies all supported intents and rejects unsupported questions', () => {
    assert.equal(deterministicClassifyQuestion('What is the current score?').intent, 'CURRENT_SCORE');
    assert.equal(deterministicClassifyQuestion('How many wickets have fallen?').intent, 'CURRENT_WICKETS');
    assert.equal(deterministicClassifyQuestion('How many overs bowled?').intent, 'CURRENT_OVERS');
    assert.equal(deterministicClassifyQuestion('What is the current run rate?').intent, 'CURRENT_RUN_RATE');
    assert.equal(deterministicClassifyQuestion('Who is the top scorer?').intent, 'TOP_SCORER');
    assert.equal(deterministicClassifyQuestion('Who has the most wickets?').intent, 'TOP_WICKET_TAKER');
    assert.deepEqual(deterministicClassifyQuestion('How many runs in over 4?'), {
      intent: 'RUNS_IN_OVER',
      inningsNumber: null,
      overNumber: 4,
    });
    assert.equal(deterministicClassifyQuestion('How many runs in the last over?').intent, 'LAST_OVER_RUNS');
    assert.equal(deterministicClassifyQuestion('How many fours and sixes boundaries?').intent, 'BOUNDARIES');
    assert.equal(deterministicClassifyQuestion('How many extras so far?').intent, 'EXTRAS');
    assert.equal(deterministicClassifyQuestion('Who won the 2011 World Cup?').intent, 'UNSUPPORTED');
  });

  it('renders verified placeholders and rejects unknown placeholders or raw numeric literals', () => {
    const facts = {
      'topScorer.name': 'Aarav Sharma (Demo)',
      'topScorer.runs': 42,
    };

    const rendered = validateAndRenderAnswerTemplate(
      'The top scorer is {{topScorer.name}} with {{topScorer.runs}} runs.',
      facts
    );
    assert.equal(rendered, 'The top scorer is Aarav Sharma (Demo) with 42 runs.');

    assert.throws(() =>
      validateAndRenderAnswerTemplate('Score is {{unknown.field}}.', facts)
    );
    assert.throws(() =>
      validateAndRenderAnswerTemplate('The top scorer has 99 runs.', facts)
    );
  });
});

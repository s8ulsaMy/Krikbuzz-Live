import {
  CLASSIFIER_JSON_SCHEMA,
  questionClassificationSchema,
} from './ask-match.schema.js';
import {
  buildClassifierInput,
  CLASSIFIER_SYSTEM_INSTRUCTION,
} from './ask-match.prompt.js';

export function deterministicClassifyQuestion(question) {
  const q = question.toLowerCase();
  const overMatch = q.match(/\bover\s*(\d+)\b/);
  const inningsMatch = q.match(/\binnings\s*(\d+)\b/);
  const overNumber = overMatch ? Number.parseInt(overMatch[1], 10) : null;
  const inningsNumber = inningsMatch ? Number.parseInt(inningsMatch[1], 10) : null;

  if (/\b(top\s*scorer|most\s*runs|highest\s*scorer|leading\s*scorer)\b/.test(q)) {
    return { intent: 'TOP_SCORER', inningsNumber, overNumber: null };
  }
  if (/\b(top\s*wicket|most\s*wickets|leading\s*wicket|best\s*bowler)\b/.test(q)) {
    return { intent: 'TOP_WICKET_TAKER', inningsNumber, overNumber: null };
  }
  if (/\b(last\s*over|previous\s*over)\b/.test(q)) {
    return { intent: 'LAST_OVER_RUNS', inningsNumber, overNumber: null };
  }
  if (overNumber && /\b(run|runs|scored|score)\b/.test(q)) {
    return { intent: 'RUNS_IN_OVER', inningsNumber, overNumber };
  }
  if (/\b(run\s*rate|crr|economy)\b/.test(q)) {
    return { intent: 'CURRENT_RUN_RATE', inningsNumber, overNumber: null };
  }
  if (/\b(wicket|wickets|outs)\b/.test(q)) {
    return { intent: 'CURRENT_WICKETS', inningsNumber, overNumber: null };
  }
  if (/\b(overs|how\s*many\s*overs|current\s*over)\b/.test(q)) {
    return { intent: 'CURRENT_OVERS', inningsNumber, overNumber: null };
  }
  if (/\b(boundar|fours|sixes)\b/.test(q)) {
    return { intent: 'BOUNDARIES', inningsNumber, overNumber: null };
  }
  if (/\b(extra|extras|wide|wides|no\s*ball|byes)\b/.test(q)) {
    return { intent: 'EXTRAS', inningsNumber, overNumber: null };
  }
  if (/\b(score|total\s*runs|how\s*many\s*runs)\b/.test(q)) {
    return { intent: 'CURRENT_SCORE', inningsNumber, overNumber: null };
  }

  return { intent: 'UNSUPPORTED', inningsNumber: null, overNumber: null };
}

export function createQuestionClassifier({ provider, logger } = {}) {
  const classify = async (question) => {
    if (!provider || !provider.isConfigured?.()) {
      return deterministicClassifyQuestion(question);
    }

    try {
      const raw = await provider.generateStructuredJson({
        systemInstruction: CLASSIFIER_SYSTEM_INSTRUCTION,
        input: buildClassifierInput(question),
        schema: CLASSIFIER_JSON_SCHEMA,
      });

      const parsed = questionClassificationSchema.safeParse(raw);
      if (!parsed.success) {
        logger?.warn('Ask-Match classifier returned invalid schema; falling back to UNSUPPORTED');
        return { intent: 'UNSUPPORTED', inningsNumber: null, overNumber: null };
      }

      return parsed.data;
    } catch (err) {
      logger?.warn('Ask-Match classifier failed; using deterministic fallback', {
        code: err?.code || err?.name,
      });
      return deterministicClassifyQuestion(question);
    }
  };

  return { classify };
}

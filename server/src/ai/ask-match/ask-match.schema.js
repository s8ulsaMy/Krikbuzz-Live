import { z } from 'zod';

export const ASK_INTENTS = Object.freeze([
  'CURRENT_SCORE',
  'CURRENT_WICKETS',
  'CURRENT_OVERS',
  'CURRENT_RUN_RATE',
  'TOP_SCORER',
  'TOP_WICKET_TAKER',
  'RUNS_IN_OVER',
  'LAST_OVER_RUNS',
  'BOUNDARIES',
  'EXTRAS',
  'UNSUPPORTED',
]);

export const questionClassificationSchema = z
  .object({
    intent: z.enum(ASK_INTENTS),
    inningsNumber: z.number().int().min(1).nullable().optional().default(null),
    overNumber: z.number().int().min(1).nullable().optional().default(null),
  })
  .strict();

export const CLASSIFIER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: [...ASK_INTENTS] },
    inningsNumber: { type: ['integer', 'null'], minimum: 1 },
    overNumber: { type: ['integer', 'null'], minimum: 1 },
  },
  required: ['intent', 'inningsNumber', 'overNumber'],
  additionalProperties: false,
};

export const answerTemplateSchema = z
  .object({
    answerTemplate: z.string().trim().min(1).max(400),
  })
  .strict();

export const ANSWER_TEMPLATE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    answerTemplate: { type: 'string' },
  },
  required: ['answerTemplate'],
  additionalProperties: false,
};

export function validateAndRenderAnswerTemplate(template, factsMap) {
  if (!template || typeof template !== 'string') {
    throw new Error('Empty answerTemplate');
  }

  // Strip valid {{factKey}} placeholders first to check for raw ungrounded numbers
  const placeholders = [...template.matchAll(/\{\{([a-zA-Z0-9_.]+)\}\}/g)];
  for (const match of placeholders) {
    const key = match[1];
    if (!(key in factsMap) || factsMap[key] === null || factsMap[key] === undefined) {
      throw new Error(`Unknown or unavailable placeholder: ${key}`);
    }
  }

  const withoutPlaceholders = template.replace(/\{\{[a-zA-Z0-9_.]+\}\}/g, '');
  if (/\d/.test(withoutPlaceholders)) {
    throw new Error('Answer template contains raw numeric literals outside verified placeholders');
  }

  const rendered = template.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_full, key) =>
    String(factsMap[key])
  );

  if (rendered.length > 500) {
    throw new Error('Rendered answer exceeds maximum length');
  }

  return rendered;
}

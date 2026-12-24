import { ASK_INTENTS } from './ask-match.schema.js';

export const CLASSIFIER_SYSTEM_INSTRUCTION = `You classify cricket match questions into one allowlisted intent.
Allowed intents: ${ASK_INTENTS.join(', ')}.

Rules:
- Choose UNSUPPORTED for any question not directly answerable by the allowed intents (e.g. weather, predictions, player biographies, general trivia, SQL, or unrelated topics).
- Extract inningsNumber and overNumber as integers >= 1 only if explicitly mentioned, otherwise null.
- Support English, Hindi, and Hinglish phrasing.
- Return JSON matching the required schema.`;

export function buildClassifierInput(question) {
  return `Classify this cricket match question:\n<question>\n${question}\n</question>`;
}

export const ANSWER_TEMPLATE_SYSTEM_INSTRUCTION = `You write a concise, natural one-sentence cricket match answer using ONLY {{factKey}} placeholders.
Rules:
1. Never write any raw numbers (0-9) anywhere in answerTemplate. Always use {{factKey}} placeholders for all numbers.
2. Only use the exact fact keys provided in the prompt.
3. Do not invent player names, teams, or statistics.
4. Return JSON matching the required schema.`;

export function buildAnswerTemplateInput({ question, intent, availableKeys }) {
  return `Question: ${question}\nIntent: ${intent}\nAllowed placeholder keys: ${availableKeys.join(', ')}\nWrite a clear single-sentence answerTemplate using these placeholders.`;
}

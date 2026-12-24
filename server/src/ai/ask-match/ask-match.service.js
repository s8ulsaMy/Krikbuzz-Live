import { NotFoundError } from '../../utils/errors.js';
import { createAnswerGenerator } from './answer-generator.js';
import { fetchMatchFactsForIntent } from './ask-match.repository.js';
import { createQuestionClassifier } from './question-classifier.js';

export function createAskMatchService({
  provider = null,
  rateLimiter = null,
  logger,
} = {}) {
  const classifier = createQuestionClassifier({ provider, logger });
  const generator = createAnswerGenerator({ provider, logger });

  const ask = async ({ matchId, question, rateLimitKey = 'anonymous' }) => {
    if (rateLimiter) {
      await rateLimiter.checkAndConsume(`ask:${rateLimitKey}`);
    }

    const classification = await classifier.classify(question);
    const facts = await fetchMatchFactsForIntent({
      matchId,
      intent: classification.intent,
      inningsNumber: classification.inningsNumber,
      overNumber: classification.overNumber,
    });

    if (!facts.matchFound) {
      throw new NotFoundError(`Match "${matchId}" not found`);
    }

    const answer = await generator.generate({
      question,
      intent: classification.intent,
      facts,
    });

    return { answer };
  };

  return { ask };
}

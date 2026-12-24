import { ServiceUnavailableError, UnprocessableEntityError } from '../utils/errors.js';
import { MODERATION_JSON_SCHEMA, moderationDecisionSchema } from './moderation.schema.js';
import { buildModerationInput, MODERATION_SYSTEM_INSTRUCTION } from './prompts/moderation.prompt.js';

export function createModerationService({ provider, enabled = true, logger }) {
  const moderateMessage = async (text) => {
    if (!enabled || !provider) {
      throw new ServiceUnavailableError('Chat moderation service is unavailable');
    }

    let rawDecision;
    try {
      rawDecision = await provider.generateStructuredJson({
        systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
        input: buildModerationInput(text),
        schema: MODERATION_JSON_SCHEMA,
      });
    } catch (err) {
      logger?.error('Moderation provider failed', {
        code: err?.code || err?.name || 'MODERATION_UNAVAILABLE',
      });
      throw new ServiceUnavailableError('Chat moderation service is temporarily unavailable');
    }

    const parsed = moderationDecisionSchema.safeParse(rawDecision);
    if (!parsed.success) {
      logger?.error('Moderation provider returned malformed decision', {
        issues: parsed.error.issues.length,
      });
      throw new ServiceUnavailableError('Chat moderation service returned an invalid response');
    }

    const decision = parsed.data;
    if (!decision.allowed) {
      throw new UnprocessableEntityError(
        'Your message was blocked by chat moderation.',
        'CONTENT_REJECTED'
      );
    }

    return decision;
  };

  return {
    moderateMessage,
  };
}

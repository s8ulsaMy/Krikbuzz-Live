import {
  claimPendingCommentaryBatch,
  markCommentaryRetryOrFailed,
  requeueStaleCommentary,
  saveGeneratedCommentary,
} from './commentary.repository.js';
import {
  COMMENTARY_JSON_SCHEMA,
  commentaryOutputSchema,
  validateCommentaryAgainstDelivery,
} from './commentary.schema.js';
import { buildCommentaryInput, COMMENTARY_SYSTEM_INSTRUCTION } from './commentary.prompt.js';

function isPermanentProviderError(err) {
  const status = err?.status ?? err?.statusCode;
  return status === 400 || status === 401 || status === 403 || err?.code === 'AI_NOT_CONFIGURED';
}

export function createCommentaryService({
  provider,
  providerName = 'gemini',
  modelName = 'gemini-helium',
  maxAttempts = 8,
  retryBaseMs = 2000,
  maxDelayMs = 60000,
  staleTimeoutMs = 30000,
  logger,
} = {}) {
  const generateAndValidate = async (delivery) => {
    const raw = await provider.generateStructuredJson({
      systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
      input: buildCommentaryInput(delivery),
      schema: COMMENTARY_JSON_SCHEMA,
    });

    const parsed = commentaryOutputSchema.safeParse(raw);
    if (!parsed.success) {
      const err = new Error(parsed.error.issues.map((i) => i.message).join('; '));
      err.code = 'INVALID_COMMENTARY_OUTPUT';
      throw err;
    }

    validateCommentaryAgainstDelivery(parsed.data.commentary, delivery);
    return parsed.data.commentary;
  };

  const processClaimedRecord = async (record) => {
    const { id: commentaryId, claimToken, attempts, ball } = record;

    try {
      const text = await generateAndValidate(ball);
      const res = await saveGeneratedCommentary({
        commentaryId,
        claimToken,
        text,
        provider: providerName,
        model: modelName,
      });

      if (res.saved) {
        logger?.info('Commentary generated', {
          matchId: ball.matchId,
          seq: ball.seq,
          commentaryId,
        });
      }
      return { status: res.saved ? 'GENERATED' : 'CLAIM_LOST' };
    } catch (err) {
      const permanent = isPermanentProviderError(err);
      const retryAfterMs = err?.retryAfterSeconds ? err.retryAfterSeconds * 1000 : 0;
      const expDelay = Math.min(retryBaseMs * Math.pow(2, Math.max(0, attempts - 1)), maxDelayMs);
      const jitter = Math.floor(Math.random() * Math.min(500, expDelay * 0.2));
      const retryDelayMs = Math.max(retryAfterMs, expDelay + jitter);

      await markCommentaryRetryOrFailed({
        commentaryId,
        claimToken,
        attempts,
        maxAttempts,
        errorCode: err?.code || err?.status || err?.name || 'COMMENTARY_ERROR',
        retryDelayMs,
        permanent,
      });

      logger?.warn('Commentary generation failed', {
        matchId: ball.matchId,
        seq: ball.seq,
        attempts,
        permanent,
        code: err?.code || err?.status || err?.name,
      });

      return { status: permanent || attempts >= maxAttempts ? 'FAILED' : 'RETRY' };
    }
  };

  const runBatchOnce = async ({ concurrency = 2, matchId = null } = {}) => {
    const staleBefore = new Date(Date.now() - staleTimeoutMs);
    const requeued = await requeueStaleCommentary(staleBefore);
    if (requeued > 0) {
      logger?.warn('Requeued stale PROCESSING commentary records', { count: requeued });
    }

    const claimed = await claimPendingCommentaryBatch({ limit: concurrency, matchId });
    if (claimed.length === 0) {
      return { claimed: 0, generated: 0, failed: 0 };
    }

    const results = await Promise.all(claimed.map((rec) => processClaimedRecord(rec)));
    return {
      claimed: claimed.length,
      generated: results.filter((r) => r.status === 'GENERATED').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
    };
  };

  return {
    generateAndValidate,
    processClaimedRecord,
    runBatchOnce,
  };
}

import {
  claimPendingEventsBatch,
  markOutboxPublished,
  markOutboxRetryOrFailed,
  requeueStaleProcessingEvents,
} from './outbox.repository.js';

export function buildNotificationEnvelope(event) {
  if (event.eventType === 'leaderboard.updated') {
    return {
      type: event.eventType,
      matchId: event.aggregateId,
      innings: event.payload?.innings ?? null,
      over: event.payload?.over ?? null,
      eventKey: event.eventKey,
    };
  }

  if (event.eventType === 'commentary.generated') {
    return {
      type: event.eventType,
      matchId: event.aggregateId,
      seq: event.aggregateSeq ?? event.payload?.ballSeq ?? null,
      ballId: event.payload?.ballId ?? null,
      commentaryId: event.payload?.commentaryId ?? null,
      eventKey: event.eventKey,
    };
  }

  return {
    type: event.eventType,
    matchId: event.aggregateId,
    seq: event.aggregateSeq ?? event.payload?.seq ?? null,
    eventKey: event.eventKey,
  };
}

export function createOutboxDispatcher({
  publisher,
  maxAttempts = 10,
  staleTimeoutMs = 15000,
  batchSize = 50,
  baseRetryDelayMs = 250,
  logger,
}) {
  const dispatchOnce = async () => {
    const staleBefore = new Date(Date.now() - staleTimeoutMs);
    const requeued = await requeueStaleProcessingEvents(staleBefore);
    if (requeued > 0) {
      logger?.warn('Requeued stale PROCESSING outbox events', { count: requeued });
    }

    const events = await claimPendingEventsBatch(batchSize);
    if (events.length === 0) {
      return { claimed: 0, published: 0, failed: 0 };
    }

    let published = 0;
    let failed = 0;
    const blockedAggregates = new Set();

    for (const event of events) {
      const aggKey = `${event.aggregateType}:${event.aggregateId}`;
      if (blockedAggregates.has(aggKey)) {
        // Preserve per-match ordering if an earlier event in the batch failed
        await markOutboxRetryOrFailed(event.id, {
          attempts: Math.max(0, event.attempts - 1),
          maxAttempts,
          errorCode: 'PREDECESSOR_FAILED',
          retryDelayMs: baseRetryDelayMs,
        });
        continue;
      }

      try {
        const envelope = buildNotificationEnvelope(event);
        const { publishDurationMs } = await publisher.publishMatchNotification(
          event.aggregateId,
          envelope
        );
        await markOutboxPublished(event.id);
        published += 1;

        const commitToPubMs = Date.now() - new Date(event.createdAt).getTime();
        logger?.info('Outbox event published', {
          eventKey: event.eventKey,
          matchId: event.aggregateId,
          seq: envelope.seq,
          publishDurationMs,
          commitToPubMs,
        });
      } catch (err) {
        failed += 1;
        blockedAggregates.add(aggKey);
        const retryDelayMs = Math.min(
          baseRetryDelayMs * Math.pow(2, Math.max(0, event.attempts - 1)),
          30000
        );
        await markOutboxRetryOrFailed(event.id, {
          attempts: event.attempts,
          maxAttempts,
          errorCode: err.code || err.name || 'REDIS_PUBLISH_FAILED',
          retryDelayMs,
        });
        logger?.warn('Outbox event publish failed', {
          eventKey: event.eventKey,
          attempts: event.attempts,
          maxAttempts,
          message: err.message,
        });
      }
    }

    return { claimed: events.length, published, failed };
  };

  return {
    dispatchOnce,
  };
}

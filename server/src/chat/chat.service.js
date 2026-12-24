import { findMatchById } from '../repositories/match.repository.js';
import { NotFoundError } from '../utils/errors.js';
import { getChatHistory, persistApprovedChatMessage } from './chat.repository.js';

export function formatChatMessage(record) {
  return {
    id: record.id,
    matchId: record.matchId,
    seq: record.seq,
    userId: record.userId,
    userName: record.user?.name ?? 'Fan',
    text: record.text,
    createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
  };
}

export function createChatService({ rateLimiter, moderationService }) {
  const postMessage = async ({ matchId, userId, text }) => {
    const match = await findMatchById(matchId);
    if (!match) {
      throw new NotFoundError(`Match "${matchId}" not found`);
    }

    // Rate limit BEFORE Gemini moderation so abusive users cannot exhaust AI quota
    await rateLimiter.checkAndConsume(userId);

    // AI moderation (fails closed with 503 if unavailable, 422 if rejected)
    await moderationService.moderateMessage(text);

    // Persist ChatMessage + OutboxEvent atomically
    const saved = await persistApprovedChatMessage({
      matchId,
      userId,
      text,
    });

    return {
      message: formatChatMessage(saved),
    };
  };

  const getHistory = async ({ matchId, cursor = null, limit = 50 }) => {
    const match = await findMatchById(matchId);
    if (!match) {
      throw new NotFoundError(`Match "${matchId}" not found`);
    }

    const { messages, nextCursor } = await getChatHistory({ matchId, cursor, limit });
    return {
      messages: messages.map(formatChatMessage),
      nextCursor,
    };
  };

  return {
    postMessage,
    getHistory,
  };
}

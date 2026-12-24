import { DEFAULT_REPLAY_BATCH_SIZE } from './websocket.constants.js';
import {
  fetchBallsBatch,
  formatBallWsEvent,
  getMatchHighWaterMark,
} from './replay.service.js';
import { fetchChatMessagesAfterSeq } from '../chat/chat.repository.js';
import { formatChatMessage } from '../chat/chat.service.js';

export function createMatchRoom({
  matchId,
  connectionManager,
  batchSize = DEFAULT_REPLAY_BATCH_SIZE,
  logger,
}) {
  const members = new Set();
  let draining = false;
  let dirty = false;
  let drainPromise = null;
  let replayBatches = 0;

  let chatDraining = false;
  let chatDirty = false;
  let chatDrainPromise = null;

  const addClient = (conn) => {
    members.add(conn);
    notify();
  };

  const removeClient = (conn) => {
    members.delete(conn);
  };

  const notify = () => {
    dirty = true;
    if (!draining && members.size > 0) {
      drainPromise = runDrain();
    }
    return drainPromise;
  };

  const runDrain = async () => {
    draining = true;
    try {
      while (dirty && members.size > 0) {
        dirty = false;

        let minLastSentSeq = Infinity;
        for (const conn of members) {
          if (conn.lastSentSeq < minLastSentSeq) {
            minLastSentSeq = conn.lastSentSeq;
          }
        }
        if (!Number.isFinite(minLastSentSeq)) {
          continue;
        }

        const matchState = await getMatchHighWaterMark(matchId);
        if (!matchState || matchState.lastBallSeq <= minLastSentSeq) {
          continue;
        }

        const highWaterMark = matchState.lastBallSeq;
        let cursor = minLastSentSeq;

        while (cursor < highWaterMark && members.size > 0) {
          const batch = await fetchBallsBatch({
            matchId,
            afterSeq: cursor,
            maxSeq: highWaterMark,
            batchSize,
          });

          if (batch.length === 0) {
            break;
          }

          replayBatches += 1;

          for (const ball of batch) {
            const serialized = JSON.stringify(formatBallWsEvent(ball));
            for (const conn of members) {
              if (conn.lastSentSeq < ball.seq) {
                const sent = connectionManager.sendSerialized(conn, serialized);
                if (sent) {
                  conn.lastSentSeq = ball.seq;
                } else {
                  members.delete(conn);
                }
              }
            }
          }

          cursor = batch[batch.length - 1].seq;
        }
      }
    } catch (err) {
      logger?.error('Error draining match room', {
        matchId,
        message: err.message,
      });
    } finally {
      draining = false;
      drainPromise = null;
      if (dirty && members.size > 0) {
        drainPromise = runDrain();
      }
    }
  };

  const notifyChat = () => {
    chatDirty = true;
    if (!chatDraining && members.size > 0) {
      chatDrainPromise = runChatDrain();
    }
    return chatDrainPromise;
  };

  const runChatDrain = async () => {
    chatDraining = true;
    try {
      while (chatDirty && members.size > 0) {
        chatDirty = false;

        let minLastSentChatSeq = Infinity;
        for (const conn of members) {
          const seq = conn.lastSentChatSeq ?? 0;
          if (seq < minLastSentChatSeq) {
            minLastSentChatSeq = seq;
          }
        }
        if (!Number.isFinite(minLastSentChatSeq)) {
          continue;
        }

        const messages = await fetchChatMessagesAfterSeq(matchId, minLastSentChatSeq, 100);
        for (const record of messages) {
          const formatted = formatChatMessage(record);
          const serialized = JSON.stringify({
            type: 'chat',
            matchId,
            seq: record.seq,
            message: {
              id: formatted.id,
              userId: formatted.userId,
              userName: formatted.userName,
              text: formatted.text,
              createdAt: formatted.createdAt,
            },
          });

          for (const conn of members) {
            if ((conn.lastSentChatSeq ?? 0) < record.seq) {
              const sent = connectionManager.sendSerialized(conn, serialized);
              if (sent) {
                conn.lastSentChatSeq = record.seq;
              } else {
                members.delete(conn);
              }
            }
          }
        }
      }
    } catch (err) {
      logger?.error('Error draining chat messages for match room', {
        matchId,
        message: err.message,
      });
    } finally {
      chatDraining = false;
      chatDrainPromise = null;
      if (chatDirty && members.size > 0) {
        chatDrainPromise = runChatDrain();
      }
    }
  };

  const broadcastNotification = (payload) => {
    if (members.size === 0) return;
    const serialized = JSON.stringify(payload);
    for (const conn of members) {
      const sent = connectionManager.sendSerialized(conn, serialized);
      if (!sent) {
        members.delete(conn);
      }
    }
  };

  return {
    matchId,
    members,
    addClient,
    removeClient,
    notify,
    notifyChat,
    broadcastNotification,
    isEmpty: () => members.size === 0,
    getMetrics: () => ({
      matchId,
      clientCount: members.size,
      replayBatches,
    }),
  };
}

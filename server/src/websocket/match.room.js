import { DEFAULT_REPLAY_BATCH_SIZE } from './websocket.constants.js';
import {
  fetchBallsBatch,
  formatBallWsEvent,
  getMatchHighWaterMark,
} from './replay.service.js';
import { fetchChatMessagesAfterSeq } from '../chat/chat.repository.js';
import { formatChatMessage } from '../chat/chat.service.js';
import { fetchCommentaryAfterSeq } from '../ai/commentary/commentary.repository.js';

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

  let commentaryDraining = false;
  let commentaryDirty = false;
  let commentaryDrainPromise = null;

  const replayClient = async (conn) => {
    conn.replaying = true;
    try {
      while (members.has(conn)) {
        const matchState = await getMatchHighWaterMark(matchId);
        if (!matchState || matchState.lastBallSeq <= conn.lastSentSeq) {
          break;
        }
        const highWaterMark = matchState.lastBallSeq;
        while (conn.lastSentSeq < highWaterMark && members.has(conn)) {
          const batch = await fetchBallsBatch({
            matchId,
            afterSeq: conn.lastSentSeq,
            maxSeq: highWaterMark,
            batchSize,
          });
          if (batch.length === 0) {
            break;
          }
          replayBatches += 1;
          for (const ball of batch) {
            if (!members.has(conn)) break;
            if (conn.lastSentSeq < ball.seq) {
              const serialized = JSON.stringify(formatBallWsEvent(ball));
              const sent = connectionManager.sendSerialized(conn, serialized);
              if (sent) {
                conn.lastSentSeq = ball.seq;
              } else {
                members.delete(conn);
                break;
              }
            }
          }
        }
      }
    } catch (err) {
      logger?.error('Error replaying client history', {
        matchId,
        message: err.message,
      });
    } finally {
      conn.replaying = false;
      if (members.has(conn)) {
        notify();
      }
    }
  };

  const addClient = (conn) => {
    members.add(conn);
    void replayClient(conn);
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
          if (!conn.replaying && conn.lastSentSeq < minLastSentSeq) {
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
            const sendStartMs = Date.now();
            const serialized = JSON.stringify(formatBallWsEvent(ball));
            let sentCount = 0;
            for (const conn of members) {
              if (conn.lastSentSeq < ball.seq) {
                const sent = connectionManager.sendSerialized(conn, serialized);
                if (sent) {
                  conn.lastSentSeq = ball.seq;
                  sentCount += 1;
                } else {
                  members.delete(conn);
                }
              }
            }
            const sendDoneMs = Date.now();
            const commitMs = ball.createdAt ? new Date(ball.createdAt).getTime() : sendDoneMs;
            logger?.debug('WebSocket ball broadcast', {
              matchId,
              seq: ball.seq,
              sentCount,
              sendDurationMs: sendDoneMs - sendStartMs,
              commitToWsSendMs: Math.max(0, sendDoneMs - commitMs),
            });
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

  const notifyCommentary = () => {
    commentaryDirty = true;
    if (!commentaryDraining && members.size > 0) {
      commentaryDrainPromise = runCommentaryDrain();
    }
    return commentaryDrainPromise;
  };

  const runCommentaryDrain = async () => {
    commentaryDraining = true;
    try {
      while (commentaryDirty && members.size > 0) {
        commentaryDirty = false;

        let minSeq = Infinity;
        for (const conn of members) {
          const seq = conn.lastSentCommentarySeq ?? 0;
          if (seq < minSeq) {
            minSeq = seq;
          }
        }
        if (!Number.isFinite(minSeq)) {
          continue;
        }

        const records = await fetchCommentaryAfterSeq(matchId, minSeq, 100);
        for (const rec of records) {
          const seq = rec.ball.seq;
          const serialized = JSON.stringify({
            type: 'commentary',
            matchId,
            seq,
            ballId: rec.ballId,
            commentaryId: rec.id,
            commentary: rec.text,
            generatedAt: rec.generatedAt ? rec.generatedAt.toISOString() : null,
          });

          for (const conn of members) {
            if ((conn.lastSentCommentarySeq ?? 0) < seq) {
              const sent = connectionManager.sendSerialized(conn, serialized);
              if (sent) {
                conn.lastSentCommentarySeq = seq;
              } else {
                members.delete(conn);
              }
            }
          }
        }
      }
    } catch (err) {
      logger?.error('Error draining commentary for match room', {
        matchId,
        message: err.message,
      });
    } finally {
      commentaryDraining = false;
      commentaryDrainPromise = null;
      if (commentaryDirty && members.size > 0) {
        commentaryDrainPromise = runCommentaryDrain();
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
    notifyCommentary,
    broadcastNotification,
    isEmpty: () => members.size === 0,
    getMetrics: () => ({
      matchId,
      clientCount: members.size,
      replayBatches,
    }),
  };
}

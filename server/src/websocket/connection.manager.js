import { WebSocket } from 'ws';
import { WS_CLOSE_SLOW_CONSUMER } from './websocket.constants.js';

export function createConnectionManager({
  heartbeatIntervalMs = 30000,
  maxBufferedBytes = 1048576,
  logger,
}) {
  const clients = new Set();
  let backpressureClosures = 0;

  const register = (ws, { matchId, since, lastChatSeq = 0 }) => {
    const conn = {
      ws,
      matchId,
      lastSentSeq: since,
      lastSentChatSeq: lastChatSeq,
      lastSentCommentarySeq: since,
      connectedAt: Date.now(),
    };
    ws.matchId = matchId;
    ws.since = since;
    ws.isAlive = true;
    clients.add(ws);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    return conn;
  };

  const unregister = (ws) => {
    clients.delete(ws);
  };

  const sendSerialized = (conn, serialized) => {
    const { ws } = conn;
    if (ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    if (ws.bufferedAmount > maxBufferedBytes) {
      backpressureClosures += 1;
      logger?.warn('Closing slow WebSocket consumer due to backpressure', {
        matchId: conn.matchId,
        bufferedAmount: ws.bufferedAmount,
        maxBufferedBytes,
      });
      clients.delete(ws);
      ws.close(WS_CLOSE_SLOW_CONSUMER, 'Slow consumer backpressure limit exceeded');
      return false;
    }

    ws.send(serialized);
    return true;
  };

  const heartbeatTimer = setInterval(() => {
    for (const ws of clients) {
      if (ws.isAlive === false) {
        logger?.warn('Terminating unresponsive WebSocket connection (missed pong)', {
          matchId: ws.matchId,
        });
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatIntervalMs);

  heartbeatTimer.unref?.();

  const closeAll = () => {
    clearInterval(heartbeatTimer);
    for (const ws of clients) {
      ws.close(1001, 'Server shutting down');
    }
    clients.clear();
  };

  return {
    clients,
    register,
    unregister,
    sendSerialized,
    closeAll,
    getMetrics: () => ({
      activeConnections: clients.size,
      backpressureClosures,
    }),
  };
}

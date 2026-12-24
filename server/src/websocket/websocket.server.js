import { WebSocketServer } from 'ws';
import { createMatchEventBus } from '../events/event.bus.js';
import { createConnectionManager } from './connection.manager.js';
import { createMatchRoomManager } from './match.room.manager.js';
import { getMatchHighWaterMark } from './replay.service.js';
import { WS_PATH } from './websocket.constants.js';
import { validateWsQuery } from './websocket.validator.js';

function rejectUpgrade(socket, statusCode, statusText, message) {
  const body = JSON.stringify({ error: statusText, message });
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n' +
      '\r\n' +
      body
  );
  socket.destroy();
}

export function attachWebSocketHub(
  httpServer,
  {
    logger,
    heartbeatIntervalMs = 30000,
    maxBufferedBytes = 1048576,
    redisUrl = 'redis://127.0.0.1:6379',
    redisEnabled = true,
    hasDatabase = true,
  }
) {
  const wss = new WebSocketServer({ noServer: true });
  const connectionManager = createConnectionManager({
    heartbeatIntervalMs,
    maxBufferedBytes,
    logger,
  });

  const eventBus = createMatchEventBus({
    url: redisUrl,
    enabled: redisEnabled,
    logger,
  });

  const roomManager = createMatchRoomManager({
    eventBus,
    connectionManager,
    logger,
  });

  const handleUpgrade = async (request, socket, head) => {
    let url;
    try {
      url = new URL(request.url || '', 'http://localhost');
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', 'Malformed WebSocket request URL');
      return;
    }

    if (url.pathname !== WS_PATH) {
      rejectUpgrade(socket, 404, 'Not Found', `WebSocket path ${url.pathname} not found`);
      return;
    }

    const validation = validateWsQuery(url.searchParams);
    if (!validation.success) {
      const details = validation.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      logger?.warn('Rejected WebSocket upgrade due to invalid query parameters', { details });
      rejectUpgrade(socket, 400, 'Bad Request', details);
      return;
    }

    const { matchId, since } = validation.data;
    let initialChatSeq = 0;

    if (hasDatabase) {
      try {
        const match = await getMatchHighWaterMark(matchId);
        if (!match) {
          rejectUpgrade(socket, 404, 'Not Found', `Match "${matchId}" not found`);
          return;
        }
        if (since > match.lastBallSeq) {
          rejectUpgrade(
            socket,
            400,
            'Bad Request',
            `since (${since}) cannot exceed match lastBallSeq (${match.lastBallSeq})`
          );
          return;
        }
        initialChatSeq = match.lastChatSeq ?? 0;
      } catch (err) {
        logger?.error('WebSocket upgrade match lookup failed', { matchId, message: err.message });
        rejectUpgrade(socket, 503, 'Service Unavailable', 'Database unavailable during handshake');
        return;
      }
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, { ...validation.data, lastChatSeq: initialChatSeq });
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  wss.on('connection', (ws, _request, params) => {
    const conn = connectionManager.register(ws, params);

    if (hasDatabase) {
      roomManager.subscribeClient(conn);
    }

    logger?.info('WebSocket client connected', {
      matchId: conn.matchId,
      since: conn.lastSentSeq,
      activeConnections: connectionManager.clients.size,
    });

    ws.on('close', (code, reason) => {
      roomManager.unsubscribeClient(conn);
      connectionManager.unregister(ws);
      logger?.info('WebSocket client disconnected', {
        matchId: conn.matchId,
        code,
        reason: reason?.toString() || undefined,
        activeConnections: connectionManager.clients.size,
      });
    });

    ws.on('error', (err) => {
      logger?.error('WebSocket client error', {
        matchId: conn.matchId,
        message: err.message,
      });
    });
  });

  const start = async () => {
    await eventBus.start();
  };

  const close = async () => {
    httpServer.off('upgrade', handleUpgrade);
    roomManager.close();
    connectionManager.closeAll();
    await eventBus.close();
    await new Promise((resolve) => {
      wss.close(() => resolve());
    });
  };

  return {
    wss,
    clients: connectionManager.clients,
    connectionManager,
    roomManager,
    eventBus,
    start,
    close,
  };
}

import { WebSocketServer } from 'ws';
import { validateWsQuery } from '../validators/wsValidators.js';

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

export function attachWebSocketServer(httpServer, { logger, heartbeatIntervalMs = 30000 }) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set();

  const handleUpgrade = (request, socket, head) => {
    let url;
    try {
      url = new URL(request.url || '', 'http://localhost');
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', 'Malformed WebSocket request URL');
      return;
    }

    if (url.pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found', `WebSocket path ${url.pathname} not found`);
      return;
    }

    const validation = validateWsQuery(url.searchParams);
    if (!validation.success) {
      const details = validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      logger.warn('Rejected WebSocket upgrade due to invalid query parameters', { details });
      rejectUpgrade(socket, 400, 'Bad Request', details);
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, validation.data);
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  wss.on('connection', (ws, _request, params) => {
    ws.matchId = params.matchId;
    ws.since = params.since;
    ws.isAlive = true;
    clients.add(ws);

    logger.info('WebSocket client connected', {
      matchId: ws.matchId,
      since: ws.since,
      activeConnections: clients.size,
    });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('close', (code, reason) => {
      clients.delete(ws);
      logger.info('WebSocket client disconnected', {
        matchId: ws.matchId,
        code,
        reason: reason?.toString() || undefined,
        activeConnections: clients.size,
      });
    });

    ws.on('error', (err) => {
      logger.error('WebSocket client error', {
        matchId: ws.matchId,
        message: err.message,
      });
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const ws of clients) {
      if (ws.isAlive === false) {
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatIntervalMs);

  heartbeatTimer.unref?.();

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeatTimer);
      httpServer.off('upgrade', handleUpgrade);

      for (const ws of clients) {
        ws.close(1001, 'Server shutting down');
      }
      clients.clear();

      wss.close(() => {
        resolve();
      });
    });

  return {
    wss,
    clients,
    close,
  };
}

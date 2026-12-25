export const WS_CONNECTION_STATES = Object.freeze({
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
  RECONNECTING: 'RECONNECTING',
  DISCONNECTED: 'DISCONNECTED',
  ERROR: 'ERROR',
});

export function getLastSeqStorageKey(matchId) {
  return `krikbuzz:lastSeq:${matchId}`;
}

export function buildWebSocketUrl({ matchId, since = 0, wsPath = '/ws', baseUrl = null }) {
  const params = new URLSearchParams({
    matchId: String(matchId),
    since: String(since),
  });

  if (baseUrl) {
    const cleanBase = baseUrl.replace(/\/$/, '');
    const pathPart = cleanBase.endsWith(wsPath) ? '' : wsPath;
    return `${cleanBase}${pathPart}?${params.toString()}`;
  }

  if (typeof window !== 'undefined' && window.location) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${wsPath}?${params.toString()}`;
  }

  return `ws://127.0.0.1:5173${wsPath}?${params.toString()}`;
}

export function isValidBallMessage(msg) {
  return (
    Boolean(msg) &&
    typeof msg === 'object' &&
    msg.type === 'ball' &&
    typeof msg.matchId === 'string' &&
    Number.isInteger(msg.seq) &&
    msg.seq > 0
  );
}

export function createMatchWebSocketClient({
  matchId,
  onBall,
  onEvent,
  onStateChange,
  fetchBallsSince,
  wsPath = '/ws',
  baseUrl = null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  WebSocketImpl = typeof WebSocket !== 'undefined' ? WebSocket : null,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  randomFn = Math.random,
  baseReconnectDelayMs = 1000,
  maxReconnectDelayMs = 30000,
} = {}) {
  if (!matchId) {
    throw new Error('matchId is required');
  }
  if (!WebSocketImpl) {
    throw new Error('WebSocket implementation is unavailable');
  }

  const storageKey = getLastSeqStorageKey(matchId);
  let lastSeq = 0;

  try {
    const saved = storage?.getItem(storageKey);
    if (saved !== null && saved !== undefined && /^\d+$/.test(saved)) {
      lastSeq = Number.parseInt(saved, 10);
    }
  } catch {
    lastSeq = 0;
  }

  let state = WS_CONNECTION_STATES.DISCONNECTED;
  let socket = null;
  let disposed = false;
  let reconnectAttempts = 0;
  let reconnectTimer = null;
  let recoveringPromise = null;
  const pendingBuffer = new Map();

  const setState = (nextState) => {
    state = nextState;
    onStateChange?.(nextState);
  };

  const persistLastSeq = (seq) => {
    lastSeq = seq;
    try {
      storage?.setItem(storageKey, String(seq));
    } catch {
      // ignore storage quota/privacy errors
    }
  };

  const deliverInOrder = (event) => {
    if (event.seq <= lastSeq) {
      return;
    }
    onBall?.(event);
    persistLastSeq(event.seq);
  };

  const flushPendingBuffer = () => {
    while (pendingBuffer.has(lastSeq + 1)) {
      const nextEvent = pendingBuffer.get(lastSeq + 1);
      pendingBuffer.delete(lastSeq + 1);
      deliverInOrder(nextEvent);
    }
  };

  const recoverSequenceGap = async () => {
    if (recoveringPromise) {
      return recoveringPromise;
    }

    recoveringPromise = (async () => {
      try {
        if (!fetchBallsSince) return;
        const missingBalls = await fetchBallsSince(matchId, lastSeq);
        if (Array.isArray(missingBalls)) {
          const sorted = [...missingBalls].sort((a, b) => a.seq - b.seq);
          for (const ball of sorted) {
            if (ball.seq === lastSeq + 1) {
              deliverInOrder(ball);
            } else if (ball.seq > lastSeq + 1) {
              pendingBuffer.set(ball.seq, ball);
            }
          }
        }
        flushPendingBuffer();
      } finally {
        recoveringPromise = null;
      }
    })();

    return recoveringPromise;
  };

  const handleMessage = async (rawData) => {
    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    if (parsed && typeof parsed === 'object' && parsed.type && parsed.type !== 'ball') {
      if (!parsed.matchId || parsed.matchId === matchId) {
        onEvent?.(parsed);
      }
      return;
    }

    if (!isValidBallMessage(parsed) || parsed.matchId !== matchId) {
      return;
    }

    if (parsed.seq <= lastSeq) {
      return;
    }

    if (parsed.seq === lastSeq + 1 && !recoveringPromise) {
      deliverInOrder(parsed);
      flushPendingBuffer();
      return;
    }

    // Gap detected: hold event and recover missing sequence from API
    pendingBuffer.set(parsed.seq, parsed);
    await recoverSequenceGap();
  };

  const scheduleReconnect = () => {
    if (disposed || reconnectTimer) return;
    setState(WS_CONNECTION_STATES.RECONNECTING);
    const expDelay = Math.min(baseReconnectDelayMs * Math.pow(2, reconnectAttempts), maxReconnectDelayMs);
    const jitter = Math.floor(randomFn() * Math.min(1000, expDelay * 0.3));
    reconnectAttempts += 1;

    reconnectTimer = setTimeoutFn(() => {
      reconnectTimer = null;
      if (!disposed) {
        connect();
      }
    }, expDelay + jitter);
  };

  const connect = () => {
    if (disposed) return;
    if (reconnectTimer) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }

    setState(reconnectAttempts > 0 ? WS_CONNECTION_STATES.RECONNECTING : WS_CONNECTION_STATES.CONNECTING);
    const url = buildWebSocketUrl({ matchId, since: lastSeq, wsPath, baseUrl });
    const ws = new WebSocketImpl(url);
    socket = ws;

    ws.onopen = () => {
      if (disposed || socket !== ws) return;
      reconnectAttempts = 0;
      setState(WS_CONNECTION_STATES.CONNECTED);
    };

    ws.onmessage = (event) => {
      if (disposed || socket !== ws) return;
      void handleMessage(event.data);
    };

    ws.onerror = () => {
      if (disposed || socket !== ws) return;
      setState(WS_CONNECTION_STATES.ERROR);
    };

    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
      }
      if (disposed) {
        setState(WS_CONNECTION_STATES.DISCONNECTED);
        return;
      }
      scheduleReconnect();
    };
  };

  const dispose = () => {
    disposed = true;
    if (reconnectTimer) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close(1000, 'Client disposed');
      socket = null;
    }
    pendingBuffer.clear();
    setState(WS_CONNECTION_STATES.DISCONNECTED);
  };

  return {
    connect,
    dispose,
    getState: () => state,
    getLastSeq: () => lastSeq,
  };
}

import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/apiClient.js';
import {
  createMatchWebSocketClient,
  WS_CONNECTION_STATES,
} from '../services/websocket.service.js';

async function defaultFetchBallsSince(matchId, since) {
  const data = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
  return data?.balls ?? [];
}

export function useMatchSocket(matchId, { onBall, enabled = true } = {}) {
  const [connectionState, setConnectionState] = useState(WS_CONNECTION_STATES.DISCONNECTED);
  const [lastSeq, setLastSeq] = useState(0);
  const onBallRef = useRef(onBall);
  onBallRef.current = onBall;

  useEffect(() => {
    if (!enabled || !matchId) {
      setConnectionState(WS_CONNECTION_STATES.DISCONNECTED);
      return undefined;
    }

    const client = createMatchWebSocketClient({
      matchId,
      wsPath: import.meta.env.VITE_WS_PATH || '/ws',
      baseUrl: import.meta.env.VITE_WS_URL || null,
      fetchBallsSince: defaultFetchBallsSince,
      onStateChange: setConnectionState,
      onBall: (ball) => {
        setLastSeq(ball.seq);
        onBallRef.current?.(ball);
      },
    });

    setLastSeq(client.getLastSeq());
    client.connect();

    return () => {
      client.dispose();
    };
  }, [matchId, enabled]);

  return {
    connectionState,
    lastSeq,
  };
}

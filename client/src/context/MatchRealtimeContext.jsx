import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchCommentarySince } from '../services/commentary.service.js';
import { fetchLeaderboard } from '../services/leaderboard.service.js';
import { fetchBallsSince, fetchMatchScorecard } from '../services/match.service.js';
import {
  createMatchWebSocketClient,
  WS_CONNECTION_STATES,
} from '../services/websocket.service.js';

const MatchRealtimeContext = createContext(null);

export function mergeBalls(existing, incoming) {
  const bySeq = new Map();
  for (const ball of existing) {
    if (ball?.seq != null) bySeq.set(ball.seq, ball);
  }
  for (const ball of incoming) {
    if (ball?.seq != null) bySeq.set(ball.seq, ball);
  }
  return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
}

export function mergeCommentary(existing, incoming) {
  const byBallId = new Map();
  for (const item of existing) {
    if (item?.ballId) byBallId.set(item.ballId, item);
  }
  for (const item of incoming) {
    if (item?.ballId) byBallId.set(item.ballId, item);
  }
  return Array.from(byBallId.values()).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

export function MatchRealtimeProvider({ matchId, children }) {
  const [connectionState, setConnectionState] = useState(WS_CONNECTION_STATES.DISCONNECTED);
  const [lastSeq, setLastSeq] = useState(0);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentary, setCommentary] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const chatListenersRef = useRef(new Set());

  const subscribeChatEvent = useCallback((listener) => {
    chatListenersRef.current.add(listener);
    return () => {
      chatListenersRef.current.delete(listener);
    };
  }, []);

  const refreshScorecard = useCallback(async () => {
    if (!matchId) return null;
    const data = await fetchMatchScorecard(matchId);
    setScorecard(data);
    return data;
  }, [matchId]);

  const refreshLeaderboard = useCallback(async () => {
    if (!matchId) return [];
    const data = await fetchLeaderboard(matchId);
    const list = data?.leaderboard ?? [];
    setLeaderboard(list);
    return list;
  }, [matchId]);

  const refreshAll = useCallback(async () => {
    if (!matchId) return;
    setLoading(true);
    setError(null);
    try {
      const [sc, ballsRes, commRes, lbRes] = await Promise.all([
        fetchMatchScorecard(matchId),
        fetchBallsSince(matchId, 0),
        fetchCommentarySince(matchId, 0),
        fetchLeaderboard(matchId),
      ]);
      setScorecard(sc);
      setBalls(mergeBalls([], ballsRes?.balls ?? []));
      setCommentary(mergeCommentary([], commRes?.commentary ?? []));
      setLeaderboard(lbRes?.leaderboard ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load match data');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setScorecard(null);
    setBalls([]);
    setCommentary([]);
    setLeaderboard([]);
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!matchId) {
      setConnectionState(WS_CONNECTION_STATES.DISCONNECTED);
      return undefined;
    }

    const client = createMatchWebSocketClient({
      matchId,
      wsPath: import.meta.env.VITE_WS_PATH || '/ws',
      baseUrl: import.meta.env.VITE_WS_URL || null,
      fetchBallsSince: async (id, since) => {
        const res = await fetchBallsSince(id, since);
        return res?.balls ?? [];
      },
      onStateChange: setConnectionState,
      onBall: (ball) => {
        setLastSeq(ball.seq);
        setBalls((prev) => mergeBalls(prev, [ball]));
        void refreshScorecard().catch(() => {});
      },
      onEvent: (event) => {
        if (event.type === 'commentary' && event.ballId) {
          setCommentary((prev) =>
            mergeCommentary(prev, [
              {
                ballId: event.ballId,
                seq: event.seq,
                status: 'GENERATED',
                text: event.commentary,
                generatedAt: event.generatedAt,
              },
            ])
          );
        } else if (event.type === 'leaderboard') {
          if (Array.isArray(event.leaderboard)) {
            setLeaderboard(event.leaderboard);
          } else {
            void refreshLeaderboard().catch(() => {});
          }
        } else if (event.type === 'chat') {
          for (const listener of chatListenersRef.current) {
            listener(event);
          }
        }
      },
    });

    setLastSeq(client.getLastSeq());
    client.connect();

    return () => {
      client.dispose();
    };
  }, [matchId, refreshScorecard, refreshLeaderboard]);

  const value = useMemo(
    () => ({
      matchId,
      connectionState,
      lastSeq,
      scorecard,
      balls,
      commentary,
      leaderboard,
      loading,
      error,
      refreshAll,
      refreshScorecard,
      refreshLeaderboard,
      subscribeChatEvent,
    }),
    [
      matchId,
      connectionState,
      lastSeq,
      scorecard,
      balls,
      commentary,
      leaderboard,
      loading,
      error,
      refreshAll,
      refreshScorecard,
      refreshLeaderboard,
      subscribeChatEvent,
    ]
  );

  return (
    <MatchRealtimeContext.Provider value={value}>{children}</MatchRealtimeContext.Provider>
  );
}

export function useMatchRealtimeContext() {
  const ctx = useContext(MatchRealtimeContext);
  if (!ctx) {
    throw new Error('useMatchRealtimeContext must be used within a MatchRealtimeProvider');
  }
  return ctx;
}

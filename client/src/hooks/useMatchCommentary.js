import { useCallback, useEffect, useState } from 'react';
import { fetchCommentarySince } from '../services/commentary.service.js';

export function mergeCommentaryItems(existing, incoming) {
  const byBallId = new Map();
  for (const item of existing) {
    byBallId.set(item.ballId, item);
  }
  for (const item of incoming) {
    if (item?.ballId) {
      byBallId.set(item.ballId, item);
    }
  }
  return Array.from(byBallId.values()).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

export function useMatchCommentary(matchId) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadHistory = useCallback(async () => {
    if (!matchId) return;
    setLoading(true);
    try {
      const data = await fetchCommentarySince(matchId, 0);
      setItems((prev) => mergeCommentaryItems(prev, data?.commentary ?? []));
      setError(null);
    } catch (err) {
      setError(err.message || 'Unable to load AI commentary');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setItems([]);
    loadHistory();
  }, [loadHistory]);

  const handleIncomingWsCommentary = useCallback((wsEvent) => {
    if (wsEvent?.type !== 'commentary' || !wsEvent.ballId) return;
    const item = {
      ballId: wsEvent.ballId,
      seq: wsEvent.seq,
      status: 'GENERATED',
      text: wsEvent.commentary,
      generatedAt: wsEvent.generatedAt,
    };
    setItems((prev) => mergeCommentaryItems(prev, [item]));
  }, []);

  return {
    items,
    loading,
    error,
    handleIncomingWsCommentary,
    refreshCommentary: loadHistory,
  };
}

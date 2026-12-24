import { useCallback, useState } from 'react';
import { askMatchQuestion } from '../services/askMatch.service.js';

export function useAskMatch(matchId) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const ask = useCallback(
    async (question) => {
      const trimmed = question.trim();
      if (!trimmed || !matchId) return { ok: false };

      setLoading(true);
      setError(null);
      try {
        const res = await askMatchQuestion(matchId, trimmed);
        setEntries((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${prev.length}`,
            question: trimmed,
            answer: res.answer,
          },
        ]);
        return { ok: true, answer: res.answer };
      } catch (err) {
        setError(err.message || 'Failed to get an answer');
        return { ok: false, error: err };
      } finally {
        setLoading(false);
      }
    },
    [matchId]
  );

  return {
    entries,
    loading,
    error,
    ask,
    clearError: () => setError(null),
  };
}

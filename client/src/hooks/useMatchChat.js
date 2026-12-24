import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChatHistory, sendChatMessage } from '../services/chat.service.js';

export function mergeChatMessages(existing, incoming) {
  const byId = new Map();
  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    if (msg?.id) {
      byId.set(msg.id, msg);
    }
  }
  return Array.from(byId.values()).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

export function useMatchChat(matchId, { token = null, connectionState = 'DISCONNECTED' } = {}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const prevConnStateRef = useRef(connectionState);

  const loadHistory = useCallback(async () => {
    if (!matchId) return;
    setLoading(true);
    try {
      const data = await fetchChatHistory(matchId, { limit: 50 });
      setMessages((prev) => mergeChatMessages(prev, data?.messages ?? []));
      setError(null);
    } catch (err) {
      setError(err.message || 'Unable to load chat history');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setMessages([]);
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const prev = prevConnStateRef.current;
    prevConnStateRef.current = connectionState;
    if (connectionState === 'CONNECTED' && prev !== 'CONNECTED' && prev !== 'CONNECTING') {
      loadHistory();
    }
  }, [connectionState, loadHistory]);

  const handleIncomingWsChat = useCallback((wsEvent) => {
    if (wsEvent?.type !== 'chat' || !wsEvent.message) return;
    const normalized = {
      ...wsEvent.message,
      seq: wsEvent.seq,
      matchId: wsEvent.matchId,
    };
    setMessages((prev) => mergeChatMessages(prev, [normalized]));
  }, []);

  const sendMessage = useCallback(
    async (text) => {
      if (!token) {
        setError('Please log in to send chat messages.');
        return { ok: false };
      }
      setSending(true);
      setError(null);
      try {
        const res = await sendChatMessage(matchId, { text, token });
        if (res?.message) {
          setMessages((prev) => mergeChatMessages(prev, [res.message]));
        }
        return { ok: true, message: res?.message };
      } catch (err) {
        if (err.status === 422) {
          setError(err.message || 'Your message was blocked by chat moderation.');
        } else if (err.status === 429) {
          const waitText = err.retryAfterSeconds ? ` Retry in ${err.retryAfterSeconds}s.` : '';
          setError(`Rate limit reached.${waitText}`);
        } else if (err.status === 503) {
          setError('Chat moderation is temporarily unavailable. Please try again shortly.');
        } else {
          setError(err.message || 'Failed to send message');
        }
        return { ok: false, error: err };
      } finally {
        setSending(false);
      }
    },
    [matchId, token]
  );

  return {
    messages,
    loading,
    sending,
    error,
    sendMessage,
    handleIncomingWsChat,
    refreshHistory: loadHistory,
    clearError: () => setError(null),
  };
}

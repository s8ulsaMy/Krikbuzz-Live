import { ApiError, apiRequest } from './apiClient.js';

export function fetchChatHistory(matchId, { cursor = null, limit = 50 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null && cursor !== undefined) {
    params.set('cursor', String(cursor));
  }
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat?${params.toString()}`);
}

export async function sendChatMessage(matchId, { text, token }) {
  const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
  const response = await fetch(`${API_BASE_URL}/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const retryAfter = response.headers.get('Retry-After');
    const message =
      data?.error?.message ||
      data?.message ||
      `Chat request failed with status ${response.status}`;
    const err = new ApiError(message, response.status, data);
    err.code = data?.error?.code || null;
    err.retryAfterSeconds = retryAfter ? Number.parseInt(retryAfter, 10) : null;
    throw err;
  }

  return data;
}

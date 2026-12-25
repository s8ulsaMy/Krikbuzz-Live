import { apiRequest } from './apiClient.js';

export function simulateMatch(matchId, { action, token }) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    token,
    body: JSON.stringify({ action }),
  });
}

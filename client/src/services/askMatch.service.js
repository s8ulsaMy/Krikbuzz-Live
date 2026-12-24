import { apiRequest } from './apiClient.js';

export function askMatchQuestion(matchId, question) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

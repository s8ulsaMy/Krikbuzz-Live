import { apiRequest } from './apiClient.js';

export function submitPrediction(matchId, { innings, over, bucket, token }) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    token,
    body: JSON.stringify({ innings, over, bucket }),
  });
}

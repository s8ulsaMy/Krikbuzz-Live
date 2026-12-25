import { apiRequest } from './apiClient.js';

export function fetchMatches() {
  return apiRequest('/api/matches');
}

export function fetchMatchScorecard(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/scorecard`);
}

export function fetchBallsSince(matchId, since = 0) {
  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(String(since))}`
  );
}

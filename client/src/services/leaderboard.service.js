import { apiRequest } from './apiClient.js';

export function fetchLeaderboard(matchId) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
}

import { apiRequest } from './apiClient.js';

export function fetchCommentarySince(matchId, since = 0) {
  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/commentary?since=${encodeURIComponent(String(since))}`
  );
}

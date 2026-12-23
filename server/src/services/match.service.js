import { calculateRunRate, formatOvers } from '../cricket/cricket.utils.js';
import { findBallsSince } from '../repositories/ball.repository.js';
import {
  findAllMatches,
  findMatchById,
  updateMatchStatus,
} from '../repositories/match.repository.js';
import { NotFoundError } from '../utils/errors.js';

export async function listMatches() {
  const matches = await findAllMatches();

  return matches.map((match) => {
    const activeInnings = match.innings[0] || null;
    const runs = activeInnings?.runs ?? 0;
    const wickets = activeInnings?.wickets ?? 0;
    const legalBalls = activeInnings?.legalBalls ?? 0;

    return {
      id: match.id,
      title: match.title,
      status: match.status,
      currentInnings: match.currentInnings,
      lastBallSeq: match.lastBallSeq,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      score: {
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        runRate: calculateRunRate(runs, legalBalls),
        battingTeam: activeInnings?.battingTeam ?? null,
        bowlingTeam: activeInnings?.bowlingTeam ?? null,
      },
    };
  });
}

export async function getMatchBallsSince(matchId, since = 0) {
  const match = await findMatchById(matchId);
  if (!match) {
    throw new NotFoundError(`Match "${matchId}" not found`);
  }

  const balls = await findBallsSince(matchId, since);
  return { balls };
}

export async function controlMatchSimulation(matchId, action) {
  const match = await findMatchById(matchId);
  if (!match) {
    throw new NotFoundError(`Match "${matchId}" not found`);
  }

  const targetStatus = action === 'pause' ? 'PAUSED' : 'LIVE';
  const updated = await updateMatchStatus(matchId, targetStatus);
  return { match: updated };
}

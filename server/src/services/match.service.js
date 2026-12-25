import { calculateRunRate, formatOvers } from '../cricket/cricket.utils.js';
import { computeScoreboardFromBalls } from '../cricket/scoreboard.engine.js';
import { findBallsSince } from '../repositories/ball.repository.js';
import {
  findAllMatches,
  findMatchById,
  findMatchScorecardById,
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

export async function getMatchScorecard(matchId) {
  const match = await findMatchScorecardById(matchId);
  if (!match) {
    throw new NotFoundError(`Match "${matchId}" not found`);
  }

  const playersById = new Map();
  for (const player of [...(match.homeTeam?.players ?? []), ...(match.awayTeam?.players ?? [])]) {
    playersById.set(player.id, player);
  }

  const toPlayerSummary = (playerId) => {
    if (!playerId) return null;
    const p = playersById.get(playerId);
    return p ? { id: p.id, name: p.name, role: p.role, battingOrder: p.battingOrder } : null;
  };

  const inningsSummaries = match.innings.map((inn) => {
    const computed = computeScoreboardFromBalls(inn.balls);
    const battingTeamPlayers =
      inn.battingTeamId === match.homeTeam.id
        ? match.homeTeam.players
        : match.awayTeam.players;

    const battedIds = new Set(computed.battingStats.map((b) => b.playerId));
    const batting = computed.battingStats
      .map((stat) => {
        const player = playersById.get(stat.playerId);
        return {
          ...stat,
          name: player?.name ?? 'Unknown Batter',
          role: player?.role ?? null,
          battingOrder: player?.battingOrder ?? 99,
          isStriker: stat.playerId === inn.strikerId,
          isNonStriker: stat.playerId === inn.nonStrikerId,
        };
      })
      .sort((a, b) => a.battingOrder - b.battingOrder);

    const didNotBat = (battingTeamPlayers ?? [])
      .filter((p) => !battedIds.has(p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        battingOrder: p.battingOrder,
      }));

    const bowling = computed.bowlingStats.map((stat) => {
      const player = playersById.get(stat.playerId);
      return {
        ...stat,
        name: player?.name ?? 'Unknown Bowler',
        role: player?.role ?? null,
        isCurrentBowler: stat.playerId === inn.currentBowlerId,
      };
    });

    const fallOfWickets = [];
    let runningRuns = 0;
    let runningWickets = 0;
    let runningLegalBalls = 0;
    for (const ball of inn.balls) {
      runningRuns += ball.totalRuns;
      if (ball.isLegal) runningLegalBalls += 1;
      if (ball.isWicket) {
        runningWickets += 1;
        const dismissed = playersById.get(ball.dismissedPlayerId);
        fallOfWickets.push({
          wicketNumber: runningWickets,
          score: runningRuns,
          over: formatOvers(runningLegalBalls),
          playerId: ball.dismissedPlayerId,
          playerName: dismissed?.name ?? 'Unknown Batter',
          wicketType: ball.wicketType,
        });
      }
    }

    const openOver = inn.overs.find((o) => o.status === 'OPEN') ?? null;
    const inProgressOver = inn.overs.find((o) => o.status === 'IN_PROGRESS') ?? null;

    return {
      id: inn.id,
      inningsNumber: inn.inningsNumber,
      status: inn.status,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: formatOvers(inn.legalBalls),
      runRate: calculateRunRate(inn.runs, inn.legalBalls),
      extras: computed.extras,
      boundaries: computed.boundaries,
      fours: computed.fours,
      sixes: computed.sixes,
      striker: toPlayerSummary(inn.strikerId),
      nonStriker: toPlayerSummary(inn.nonStrikerId),
      currentBowler: toPlayerSummary(inn.currentBowlerId),
      openOver,
      inProgressOver,
      batting,
      didNotBat,
      bowling,
      fallOfWickets,
    };
  });

  return {
    match: {
      id: match.id,
      title: match.title,
      status: match.status,
      currentInnings: match.currentInnings,
      lastBallSeq: match.lastBallSeq,
      homeTeam: {
        id: match.homeTeam.id,
        name: match.homeTeam.name,
        shortName: match.homeTeam.shortName,
        code: match.homeTeam.code,
      },
      awayTeam: {
        id: match.awayTeam.id,
        name: match.awayTeam.name,
        shortName: match.awayTeam.shortName,
        code: match.awayTeam.code,
      },
    },
    innings: inningsSummaries,
  };
}

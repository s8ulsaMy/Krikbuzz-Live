import { EXTRA_TYPES } from './delivery.constants.js';
import { calculateRunRate, formatOvers } from './cricket.utils.js';

export function computeScoreboardFromBalls(balls = []) {
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;

  const extras = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    penalties: 0,
  };

  const battingMap = new Map();
  const bowlingMap = new Map();

  const ensureBatter = (id) => {
    if (!battingMap.has(id)) {
      battingMap.set(id, {
        playerId: id,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        wicketType: null,
        strikeRate: 0,
      });
    }
    return battingMap.get(id);
  };

  const ensureBowler = (id) => {
    if (!bowlingMap.has(id)) {
      bowlingMap.set(id, {
        playerId: id,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      });
    }
    return bowlingMap.get(id);
  };

  for (const ball of balls) {
    totalRuns += ball.totalRuns;
    if (ball.isWicket) totalWickets += 1;
    if (ball.isLegal) legalBalls += 1;

    if (ball.batterRuns === 4) fours += 1;
    if (ball.batterRuns === 6) sixes += 1;

    if (ball.extraRuns > 0) {
      extras.total += ball.extraRuns;
      if (ball.extraType === EXTRA_TYPES.WIDE) extras.wides += ball.extraRuns;
      else if (ball.extraType === EXTRA_TYPES.NO_BALL) extras.noBalls += ball.extraRuns;
      else if (ball.extraType === EXTRA_TYPES.BYE) extras.byes += ball.extraRuns;
      else if (ball.extraType === EXTRA_TYPES.LEG_BYE) extras.legByes += ball.extraRuns;
      else if (ball.extraType === EXTRA_TYPES.PENALTY) extras.penalties += ball.extraRuns;
    }

    if (ball.strikerId) {
      const batter = ensureBatter(ball.strikerId);
      batter.runs += ball.batterRuns;
      if (ball.extraType !== EXTRA_TYPES.WIDE) {
        batter.ballsFaced += 1;
      }
      if (ball.batterRuns === 4) batter.fours += 1;
      if (ball.batterRuns === 6) batter.sixes += 1;
    }

    if (ball.isWicket && ball.dismissedPlayerId) {
      const dismissed = ensureBatter(ball.dismissedPlayerId);
      dismissed.isOut = true;
      dismissed.wicketType = ball.wicketType || null;
    }

    if (ball.bowlerId) {
      const bowler = ensureBowler(ball.bowlerId);
      if (ball.isLegal) bowler.legalBalls += 1;
      if (ball.extraType !== EXTRA_TYPES.BYE && ball.extraType !== EXTRA_TYPES.LEG_BYE && ball.extraType !== EXTRA_TYPES.PENALTY) {
        bowler.runsConceded += ball.totalRuns;
      }
      if (ball.isWicket && ball.wicketType !== 'RUN_OUT') {
        bowler.wickets += 1;
      }
    }
  }

  for (const batter of battingMap.values()) {
    batter.strikeRate =
      batter.ballsFaced > 0 ? Number(((batter.runs * 100) / batter.ballsFaced).toFixed(2)) : 0;
  }

  for (const bowler of bowlingMap.values()) {
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calculateRunRate(bowler.runsConceded, bowler.legalBalls);
  }

  return {
    totalRuns,
    totalWickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras,
    boundaries: fours + sixes,
    fours,
    sixes,
    battingStats: Array.from(battingMap.values()),
    bowlingStats: Array.from(bowlingMap.values()),
  };
}

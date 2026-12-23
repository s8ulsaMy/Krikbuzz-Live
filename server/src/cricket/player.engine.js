export function selectNextBatter({
  battingPlayers,
  strikerId,
  nonStrikerId,
  dismissedPlayerId,
  nextBatterOrder,
}) {
  const sorted = [...battingPlayers].sort((a, b) => a.battingOrder - b.battingOrder);
  const incoming = sorted.find(
    (p) =>
      p.battingOrder >= nextBatterOrder &&
      p.id !== strikerId &&
      p.id !== nonStrikerId &&
      p.id !== dismissedPlayerId
  );

  if (!incoming) {
    throw new Error('No eligible next batter available');
  }

  if (dismissedPlayerId === strikerId) {
    return {
      strikerId: incoming.id,
      nonStrikerId,
      nextBatterOrder: incoming.battingOrder + 1,
    };
  }

  if (dismissedPlayerId === nonStrikerId) {
    return {
      strikerId,
      nonStrikerId: incoming.id,
      nextBatterOrder: incoming.battingOrder + 1,
    };
  }

  throw new Error('dismissedPlayerId must match striker or non-striker');
}

export function selectNextBowler({ bowlingPlayers, previousBowlerId, nextOverNumber }) {
  const bowlers = bowlingPlayers.filter(
    (p) => p.role === 'BOWLER' || p.role === 'ALL_ROUNDER'
  );
  const pool = (bowlers.length >= 2 ? bowlers : bowlingPlayers)
    .slice()
    .sort((a, b) => a.battingOrder - b.battingOrder);

  const candidates = pool.filter((p) => p.id !== previousBowlerId);
  const activePool = candidates.length > 0 ? candidates : pool;

  if (activePool.length === 0) {
    throw new Error('No eligible bowler available');
  }

  const index = (nextOverNumber - 1) % activePool.length;
  return activePool[index].id;
}

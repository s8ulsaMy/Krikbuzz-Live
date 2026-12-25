export function BallEventBadge({ ball }) {
  if (ball.isWicket) {
    return (
      <span className="ball-badge wicket" aria-label="Wicket">
        W
      </span>
    );
  }

  if (!ball.isLegal && ball.extraType) {
    const code = ball.extraType === 'WIDE' ? 'WD' : ball.extraType === 'NO_BALL' ? 'NB' : 'EX';
    return (
      <span className="ball-badge extra" aria-label={`Extra ${ball.extraType}`}>
        {ball.totalRuns > 1 ? `${ball.totalRuns}${code}` : code}
      </span>
    );
  }

  if (ball.batterRuns === 4 || ball.batterRuns === 6) {
    return (
      <span className="ball-badge boundary" aria-label={`${ball.batterRuns} runs`}>
        {ball.batterRuns}
      </span>
    );
  }

  return (
    <span className="ball-badge normal" aria-label={`${ball.totalRuns} runs`}>
      {ball.totalRuns}
    </span>
  );
}

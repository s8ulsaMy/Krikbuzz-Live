import { ConnectionIndicator } from '../ConnectionIndicator.jsx';

export function LiveScoreboard({ scorecard, connectionState = 'DISCONNECTED' }) {
  if (!scorecard?.match) {
    return (
      <section className="card scoreboard-hero" aria-label="Live Scoreboard">
        <div className="skeleton" style={{ width: '45%', height: '1.25rem', marginBottom: '0.75rem' }} />
        <div className="skeleton" style={{ width: '65%', height: '2rem' }} />
      </section>
    );
  }

  const { match, innings = [] } = scorecard;
  const activeInnings =
    innings.find((inn) => inn.inningsNumber === match.currentInnings) ||
    innings[innings.length - 1] ||
    null;

  const statusClass = (match.status || 'scheduled').toLowerCase();

  return (
    <section className="card scoreboard-hero" aria-label="Live Scoreboard">
      <div className="scoreboard-top">
        <div>
          <h1 className="card-title" style={{ fontSize: '1.15rem' }}>
            {match.title}
          </h1>
          <p className="muted">
            {match.homeTeam?.shortName} vs {match.awayTeam?.shortName} · Innings {match.currentInnings}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className={`match-badge ${statusClass}`} data-testid="match-status">
            {match.status}
          </span>
          <ConnectionIndicator state={connectionState} />
        </div>
      </div>

      {activeInnings ? (
        <>
          <div className="score-main">
            <div>
              <div className="muted" style={{ fontWeight: 600 }}>
                {activeInnings.battingTeam?.name} ({activeInnings.battingTeam?.shortName})
              </div>
              <div className="score-figure" data-testid="scoreboard-score">
                {activeInnings.runs}/{activeInnings.wickets}
                <span className="score-overs" data-testid="scoreboard-overs">
                  ({activeInnings.overs} ov)
                </span>
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div className="stat-label">Run Rate</div>
              <div className="stat-value" data-testid="scoreboard-runrate">
                {Number(activeInnings.runRate ?? 0).toFixed(2)}
              </div>
            </div>
          </div>

          <div className="score-meta-row">
            <div className="stat-box">
              <div className="stat-label">Striker</div>
              <div className="stat-value">{activeInnings.striker?.name ?? '—'}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Non-Striker</div>
              <div className="stat-value">{activeInnings.nonStriker?.name ?? '—'}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Bowler</div>
              <div className="stat-value">{activeInnings.currentBowler?.name ?? '—'}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Boundaries / Extras</div>
              <div className="stat-value">
                {activeInnings.fours ?? 0}x4 · {activeInnings.sixes ?? 0}x6 · {activeInnings.extras?.total ?? 0} ext
              </div>
            </div>
          </div>
        </>
      ) : (
        <p className="muted">Innings data is not available yet.</p>
      )}
    </section>
  );
}

import { useState } from 'react';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { LiveScoreboard } from '../components/scoreboard/LiveScoreboard.jsx';
import { useMatchRealtime } from '../hooks/useMatchRealtime.js';

export function ScorecardPage() {
  const { scorecard, connectionState, loading, error, refreshAll } = useMatchRealtime();
  const [selectedInningsIndex, setSelectedInningsIndex] = useState(0);

  if (loading && !scorecard) {
    return (
      <div className="card">
        <LoadingSpinner label="Loading scorecard..." />
      </div>
    );
  }

  if (error && !scorecard) {
    return <ErrorBanner message={error} onRetry={refreshAll} />;
  }

  const inningsList = scorecard?.innings ?? [];
  const activeInnings = inningsList[selectedInningsIndex] || inningsList[0] || null;

  return (
    <section aria-label="Full Match Scorecard">
      <LiveScoreboard scorecard={scorecard} connectionState={connectionState} />

      {inningsList.length > 0 && (
        <div className="tabs-row" style={{ marginTop: '1rem' }} role="tablist" aria-label="Innings">
          {inningsList.map((inn, idx) => (
            <button
              key={inn.id}
              type="button"
              role="tab"
              aria-selected={idx === selectedInningsIndex}
              className={`tab-btn ${idx === selectedInningsIndex ? 'active' : ''}`}
              onClick={() => setSelectedInningsIndex(idx)}
            >
              Innings {inn.inningsNumber}: {inn.battingTeam?.shortName} ({inn.runs}/{inn.wickets})
            </button>
          ))}
        </div>
      )}

      {!activeInnings ? (
        <div className="card">
          <p className="muted">No innings recorded yet.</p>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">{activeInnings.battingTeam?.name} Batting</h2>
              <span className="muted">
                Extras: {activeInnings.extras?.total ?? 0} (wd {activeInnings.extras?.wides ?? 0},
                nb {activeInnings.extras?.noBalls ?? 0}, b {activeInnings.extras?.byes ?? 0}, lb{' '}
                {activeInnings.extras?.legByes ?? 0})
              </span>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th>Status</th>
                    <th className="num">R</th>
                    <th className="num">B</th>
                    <th className="num">4s</th>
                    <th className="num">6s</th>
                    <th className="num">SR</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInnings.batting.map((b) => (
                    <tr key={b.playerId}>
                      <td>
                        <strong>
                          {b.name}
                          {b.isStriker ? ' *' : ''}
                        </strong>
                      </td>
                      <td className="muted">
                        {b.isOut ? b.wicketType || 'OUT' : 'not out'}
                      </td>
                      <td className="num">
                        <strong>{b.runs}</strong>
                      </td>
                      <td className="num">{b.ballsFaced}</td>
                      <td className="num">{b.fours}</td>
                      <td className="num">{b.sixes}</td>
                      <td className="num">{Number(b.strikeRate ?? 0).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {activeInnings.didNotBat?.length > 0 && (
              <p className="muted" style={{ marginTop: '0.75rem' }}>
                <strong>Did not bat:</strong>{' '}
                {activeInnings.didNotBat.map((p) => p.name).join(', ')}
              </p>
            )}
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: '0.75rem' }}>
              {activeInnings.bowlingTeam?.name} Bowling
            </h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th className="num">O</th>
                    <th className="num">R</th>
                    <th className="num">W</th>
                    <th className="num">Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInnings.bowling.map((bw) => (
                    <tr key={bw.playerId}>
                      <td>
                        <strong>
                          {bw.name}
                          {bw.isCurrentBowler ? ' *' : ''}
                        </strong>
                      </td>
                      <td className="num">{bw.overs}</td>
                      <td className="num">{bw.runsConceded}</td>
                      <td className="num">
                        <strong>{bw.wickets}</strong>
                      </td>
                      <td className="num">{Number(bw.economy ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {activeInnings.fallOfWickets?.length > 0 && (
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: '0.5rem' }}>
                Fall of Wickets
              </h2>
              <p className="muted">
                {activeInnings.fallOfWickets
                  .map((f) => `${f.score}/${f.wicketNumber} (${f.playerName}, ${f.over} ov)`)
                  .join(' · ')}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

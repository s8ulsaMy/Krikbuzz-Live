import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { fetchMatches } from '../services/match.service.js';

export function HomePage({ apiStatus, apiError, onRetryHealth }) {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMatches();
      setMatches(data?.matches ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load matches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMatches();
  }, []);

  return (
    <section aria-labelledby="home-heading">
      <div className="card scoreboard-hero" style={{ marginBottom: '1rem' }}>
        <h1 id="home-heading" className="card-title" style={{ fontSize: '1.35rem' }}>
          Krikbuzz Live — Match Centre
        </h1>
        <p className="muted" style={{ marginBottom: '1rem' }}>
          Real-time ball-by-ball cricket telemetry, AI commentary, grounded match Q&amp;A, over
          predictions, and moderated fan chat.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <Link to="/match/demo" className="btn btn-primary">
            Open Live Demo Match
          </Link>
          <Link to="/match/demo/scorecard" className="btn">
            View Scorecard
          </Link>
        </div>
      </div>

      {apiStatus === 'disconnected' && (
        <div style={{ marginBottom: '1rem' }}>
          <ErrorBanner message={apiError} onRetry={onRetryHealth} />
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Matches</h2>
          <button type="button" className="btn btn-sm" onClick={loadMatches} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && (
          <div style={{ marginBottom: '0.75rem' }}>
            <ErrorBanner message={error} onRetry={loadMatches} />
          </div>
        )}

        {loading ? (
          <LoadingSpinner label="Loading matches..." />
        ) : matches.length === 0 ? (
          <p className="muted">No matches found in the database.</p>
        ) : (
          <div className="match-grid">
            {matches.map((match) => (
              <article key={match.id} className="card" style={{ background: 'var(--surface-elevated)' }}>
                <div className="card-header">
                  <h3 className="card-title">{match.title}</h3>
                  <span className={`match-badge ${(match.status || 'scheduled').toLowerCase()}`}>
                    {match.status}
                  </span>
                </div>
                <p className="muted" style={{ marginBottom: '0.75rem' }}>
                  {match.homeTeam?.shortName} vs {match.awayTeam?.shortName} ·{' '}
                  <strong>
                    {match.score?.runs ?? 0}/{match.score?.wickets ?? 0}
                  </strong>{' '}
                  ({match.score?.overs ?? '0.0'} ov)
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <Link to={`/match/${match.id}`} className="btn btn-primary btn-sm">
                    Match Centre
                  </Link>
                  <Link to={`/match/${match.id}/scorecard`} className="btn btn-sm">
                    Scorecard
                  </Link>
                  <Link to={`/match/${match.id}/leaderboard`} className="btn btn-sm">
                    Leaderboard
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

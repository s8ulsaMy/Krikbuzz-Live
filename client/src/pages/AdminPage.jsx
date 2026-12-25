import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { simulateMatch } from '../services/admin.service.js';
import { fetchMatches } from '../services/match.service.js';

export function AdminPage() {
  const { token, user } = useAuth();
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyMatchId, setBusyMatchId] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const loadMatches = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const handleControl = async (matchId, action) => {
    setBusyMatchId(matchId);
    setError(null);
    setFeedback(null);
    try {
      const res = await simulateMatch(matchId, { action, token });
      setFeedback(`Match "${matchId}" is now ${res?.match?.status}.`);
      await loadMatches();
    } catch (err) {
      setError(err.message || `Failed to ${action} match "${matchId}"`);
    } finally {
      setBusyMatchId(null);
    }
  };

  return (
    <section aria-labelledby="admin-heading">
      <div className="card">
        <div className="card-header">
          <div>
            <h1 id="admin-heading" className="card-title" style={{ fontSize: '1.2rem' }}>
              Admin Simulator Controls
            </h1>
            <p className="muted">Signed in as {user?.email}</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadMatches} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && (
          <div style={{ marginBottom: '0.75rem' }}>
            <ErrorBanner message={error} onRetry={loadMatches} />
          </div>
        )}

        {feedback && (
          <div className="success-banner" style={{ marginBottom: '0.75rem' }}>
            {feedback}
          </div>
        )}

        {loading ? (
          <LoadingSpinner label="Loading matches..." />
        ) : matches.length === 0 ? (
          <p className="muted">No matches available.</p>
        ) : (
          <div className="form-stack">
            {matches.map((match) => {
              const isLive = match.status === 'LIVE';
              const isBusy = busyMatchId === match.id;
              return (
                <article
                  key={match.id}
                  className="card"
                  style={{ background: 'var(--surface-elevated)' }}
                >
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">{match.title}</h2>
                      <p className="muted">
                        ID: {match.id} · Seq #{match.lastBallSeq} ·{' '}
                        {match.score?.runs ?? 0}/{match.score?.wickets ?? 0} (
                        {match.score?.overs ?? '0.0'} ov)
                      </p>
                    </div>
                    <span className={`match-badge ${(match.status || 'scheduled').toLowerCase()}`}>
                      {match.status}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={isBusy || !isLive}
                      onClick={() => handleControl(match.id, 'pause')}
                    >
                      {isBusy && isLive ? 'Pausing...' : 'Pause Simulation'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy || isLive}
                      onClick={() => handleControl(match.id, 'resume')}
                    >
                      {isBusy && !isLive ? 'Resuming...' : 'Resume Simulation'}
                    </button>
                    <Link to={`/match/${match.id}`} className="btn btn-sm">
                      Open Match Centre
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

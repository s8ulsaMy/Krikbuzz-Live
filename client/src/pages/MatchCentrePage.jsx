import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';

export function MatchCentrePage({ apiStatus, apiError, onRetryHealth }) {
  return (
    <section aria-labelledby="match-centre-heading">
      <div className="card">
        <h1 id="match-centre-heading" className="card-title">
          Krikbuzz Live — Match Centre
        </h1>
        <p className="muted">
          Phase 1 foundation shell. Real-time match data, ball-by-ball replay, predictions, and AI
          features will connect here in upcoming phases.
        </p>

        {apiStatus === 'checking' && (
          <div style={{ marginTop: '1rem' }}>
            <LoadingSpinner label="Connecting to backend API..." />
          </div>
        )}

        {apiStatus === 'disconnected' && (
          <div style={{ marginTop: '1rem' }}>
            <ErrorBanner message={apiError} onRetry={onRetryHealth} />
          </div>
        )}
      </div>

      <div className="match-grid">
        <div className="card">
          <h2 className="card-title">Demo Match Placeholder (ID: demo)</h2>
          <div className="placeholder-box">
            <p className="muted">
              No live match stream attached yet. Waiting for database, simulator, and WebSocket
              broadcast integration.
            </p>
          </div>
        </div>

        <aside className="card">
          <h2 className="card-title">Match Centre Modules</h2>
          <p className="muted">
            Scorecard, AI commentary, over predictions, leaderboard, fan chat, and Ask the Match
            will appear here once enabled.
          </p>
        </aside>
      </div>
    </section>
  );
}

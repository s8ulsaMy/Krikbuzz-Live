import { ErrorBanner } from '../ErrorBanner.jsx';
import { LoadingSpinner } from '../LoadingSpinner.jsx';
import { AskMatchInput } from './AskMatchInput.jsx';
import { AskMatchMessage } from './AskMatchMessage.jsx';

export function AskMatchPanel({ entries = [], loading = false, error = null, onAsk }) {
  return (
    <section className="card" aria-label="Ask the Match AI">
      <h2 className="card-title">Ask the Match</h2>
      <p className="muted" style={{ marginBottom: '0.75rem' }}>
        Ask about current score, wickets, overs, run rate, top scorer, top wicket-taker, boundaries, or extras.
      </p>

      {error && (
        <div style={{ marginBottom: '0.75rem' }}>
          <ErrorBanner message={error} />
        </div>
      )}

      {entries.length === 0 && !loading ? (
        <p className="muted">No questions asked yet.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {entries.map((entry) => (
            <AskMatchMessage key={entry.id} entry={entry} />
          ))}
        </ul>
      )}

      {loading && (
        <div style={{ marginTop: '0.5rem' }}>
          <LoadingSpinner label="Checking live match stats..." />
        </div>
      )}

      <AskMatchInput onAsk={onAsk} loading={loading} />
    </section>
  );
}

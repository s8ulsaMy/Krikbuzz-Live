import { ErrorBanner } from '../ErrorBanner.jsx';
import { LoadingSpinner } from '../LoadingSpinner.jsx';

export function AICommentary({ items = [], loading = false, error = null, onRetry }) {
  return (
    <section className="card" aria-label="AI Ball Commentary">
      <h2 className="card-title">AI Ball-by-Ball Commentary</h2>

      {error && (
        <div style={{ marginBottom: '0.75rem' }}>
          <ErrorBanner message={error} onRetry={onRetry} />
        </div>
      )}

      {loading ? (
        <LoadingSpinner label="Loading commentary..." />
      ) : items.length === 0 ? (
        <p className="muted">No deliveries recorded yet.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {items.map((item) => (
            <li
              key={item.ballId}
              style={{
                listStyle: 'none',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                <strong>Ball #{item.seq}</strong>
                <span className="muted">{item.status}</span>
              </div>
              <p style={{ margin: '0.25rem 0 0' }}>
                {item.status === 'GENERATED' && item.text
                  ? item.text
                  : item.status === 'FAILED'
                    ? 'Commentary unavailable for this delivery.'
                    : 'Generating AI commentary...'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

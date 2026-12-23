import { Link } from 'react-router-dom';

const STATUS_LABELS = {
  checking: 'Checking API...',
  connected: 'API Connected',
  disconnected: 'API Disconnected',
};

export function AppLayout({ apiStatus, children }) {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark">KL</span>
            <span>Krikbuzz Live</span>
          </Link>

          <span className={`status-pill ${apiStatus}`} aria-live="polite">
            <span className="status-dot" aria-hidden="true" />
            <span>{STATUS_LABELS[apiStatus] || 'Unknown'}</span>
          </span>
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}

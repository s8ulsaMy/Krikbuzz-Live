import { BallItem } from './BallItem.jsx';

export function BallFeed({ balls = [], loading = false }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section className="card" aria-label="Ball-by-Ball Feed">
      <div className="card-header">
        <h2 className="card-title">Ball-by-Ball Feed</h2>
        <span className="muted">{balls.length} deliveries</span>
      </div>

      {loading && balls.length === 0 ? (
        <div className="form-stack">
          <div className="skeleton" style={{ height: '2.5rem' }} />
          <div className="skeleton" style={{ height: '2.5rem' }} />
        </div>
      ) : ordered.length === 0 ? (
        <p className="muted">Waiting for the first delivery...</p>
      ) : (
        <ul className="ball-list">
          {ordered.map((ball) => (
            <BallItem key={ball.id || ball.seq} ball={ball} />
          ))}
        </ul>
      )}
    </section>
  );
}

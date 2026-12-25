import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { submitPrediction } from '../../services/prediction.service.js';
import { ErrorBanner } from '../ErrorBanner.jsx';
import { PredictionOption } from './PredictionOption.jsx';

const BUCKETS = [
  { bucket: '0-5', label: '0–5 runs' },
  { bucket: '6-10', label: '6–10 runs' },
  { bucket: '11+', label: '11+ runs' },
];

export function PredictionPanel({ matchId, scorecard, onPredicted }) {
  const { token, isAuthenticated, isFan } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [submitted, setSubmitted] = useState(null);

  const inningsList = scorecard?.innings ?? [];
  const activeInnings =
    inningsList.find((i) => i.inningsNumber === scorecard?.match?.currentInnings) ||
    inningsList[inningsList.length - 1] ||
    null;

  const openOver = activeInnings?.openOver ?? null;
  const inProgressOver = activeInnings?.inProgressOver ?? null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!openOver || !activeInnings || !token) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitPrediction(matchId, {
        innings: activeInnings.inningsNumber,
        over: openOver.overNumber,
        bucket: selectedBucket,
        token,
      });
      setSubmitted(res?.prediction ?? null);
      onPredicted?.(res?.prediction);
    } catch (err) {
      setError(err.message || 'Unable to submit prediction');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card" aria-label="Over Predictions">
      <div className="card-header">
        <h2 className="card-title">Over Prediction</h2>
        {openOver ? (
          <span className="status-pill connected">Over {openOver.overNumber} OPEN</span>
        ) : (
          <span className="status-pill">No Open Over</span>
        )}
      </div>

      {inProgressOver && (
        <p className="muted" style={{ marginBottom: '0.5rem' }}>
          Over {inProgressOver.overNumber} is currently in progress (locked).
        </p>
      )}

      {!isAuthenticated ? (
        <p className="muted">
          <Link to="/login" style={{ color: 'var(--accent)' }}>
            Log in
          </Link>{' '}
          as a fan to predict runs for the upcoming over.
        </p>
      ) : !isFan ? (
        <p className="muted">Only FAN accounts can submit over predictions.</p>
      ) : !openOver ? (
        <p className="muted">Waiting for the next open over window...</p>
      ) : (
        <form onSubmit={handleSubmit}>
          <p className="muted">
            Predict total runs (including extras) in Innings {activeInnings.inningsNumber}, Over{' '}
            {openOver.overNumber}. Exact: 10 pts · Adjacent: 3 pts.
          </p>

          <div className="bucket-grid" role="group" aria-label="Prediction run buckets">
            {BUCKETS.map((item) => (
              <PredictionOption
                key={item.bucket}
                bucket={item.bucket}
                label={item.label}
                selected={selectedBucket === item.bucket}
                disabled={submitting}
                onSelect={setSelectedBucket}
              />
            ))}
          </div>

          {error && (
            <div style={{ marginBottom: '0.65rem' }}>
              <ErrorBanner message={error} />
            </div>
          )}

          {submitted && (
            <div className="success-banner" style={{ marginBottom: '0.65rem' }}>
              Locked prediction: Over {submitted.over} → <strong>{submitted.bucket}</strong> (
              {submitted.status})
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={submitting}
          >
            {submitting ? 'Submitting...' : `Submit Prediction for Over ${openOver.overNumber}`}
          </button>
        </form>
      )}
    </section>
  );
}

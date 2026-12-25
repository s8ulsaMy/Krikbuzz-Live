import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { LiveScoreboard } from '../components/scoreboard/LiveScoreboard.jsx';
import { useMatchRealtime } from '../hooks/useMatchRealtime.js';

export function PredictionsPage() {
  const { matchId, scorecard, connectionState, loading, error, refreshAll, refreshLeaderboard } =
    useMatchRealtime();

  if (loading && !scorecard) {
    return (
      <div className="card">
        <LoadingSpinner label="Loading match predictions..." />
      </div>
    );
  }

  if (error && !scorecard) {
    return <ErrorBanner message={error} onRetry={refreshAll} />;
  }

  return (
    <section aria-label="Match Predictions">
      <LiveScoreboard scorecard={scorecard} connectionState={connectionState} />
      <div style={{ marginTop: '1rem' }}>
        <PredictionPanel
          matchId={matchId}
          scorecard={scorecard}
          onPredicted={() => void refreshLeaderboard()}
        />
      </div>
    </section>
  );
}

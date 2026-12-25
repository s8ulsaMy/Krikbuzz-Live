import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { Leaderboard } from '../components/leaderboard/Leaderboard.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { LiveScoreboard } from '../components/scoreboard/LiveScoreboard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchRealtime } from '../hooks/useMatchRealtime.js';

export function LeaderboardPage() {
  const { user } = useAuth();
  const { scorecard, leaderboard, connectionState, loading, error, refreshAll } =
    useMatchRealtime();

  if (loading && !scorecard) {
    return (
      <div className="card">
        <LoadingSpinner label="Loading leaderboard..." />
      </div>
    );
  }

  if (error && !scorecard) {
    return <ErrorBanner message={error} onRetry={refreshAll} />;
  }

  return (
    <section aria-label="Match Leaderboard">
      <LiveScoreboard scorecard={scorecard} connectionState={connectionState} />
      <div style={{ marginTop: '1rem' }}>
        <Leaderboard entries={leaderboard} loading={loading} currentUserId={user?.id} />
      </div>
    </section>
  );
}

import { useEffect } from 'react';
import { AICommentary } from '../components/ai/AICommentary.jsx';
import { AskMatchPanel } from '../components/ai/AskMatchPanel.jsx';
import { BallFeed } from '../components/balls/BallFeed.jsx';
import { ChatPanel } from '../components/chat/ChatPanel.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { Leaderboard } from '../components/leaderboard/Leaderboard.jsx';
import { LoadingSpinner } from '../components/LoadingSpinner.jsx';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { LiveScoreboard } from '../components/scoreboard/LiveScoreboard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useAskMatch } from '../hooks/useAskMatch.js';
import { useMatchChat } from '../hooks/useMatchChat.js';
import { useMatchRealtime } from '../hooks/useMatchRealtime.js';

export function MatchCentrePage() {
  const { token, user, isAuthenticated } = useAuth();
  const {
    matchId,
    connectionState,
    scorecard,
    balls,
    commentary,
    leaderboard,
    loading,
    error,
    refreshAll,
    refreshLeaderboard,
    subscribeChatEvent,
  } = useMatchRealtime();

  const {
    messages,
    loading: chatLoading,
    sending: chatSending,
    error: chatError,
    sendMessage,
    handleIncomingWsChat,
    refreshChat,
  } = useMatchChat(matchId, { token, connectionState });

  const {
    entries: askEntries,
    loading: askLoading,
    error: askError,
    ask,
  } = useAskMatch(matchId);

  useEffect(() => {
    return subscribeChatEvent(handleIncomingWsChat);
  }, [subscribeChatEvent, handleIncomingWsChat]);

  if (loading && !scorecard) {
    return (
      <div className="card">
        <LoadingSpinner label="Loading live match centre..." />
      </div>
    );
  }

  if (error && !scorecard) {
    return <ErrorBanner message={error} onRetry={refreshAll} />;
  }

  return (
    <section aria-label="Live Match Centre">
      <LiveScoreboard scorecard={scorecard} connectionState={connectionState} />

      <div className="match-layout" style={{ marginTop: '1rem' }}>
        <div className="match-primary">
          <BallFeed balls={balls} loading={loading} />
          <AICommentary
            items={[...commentary].sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))}
            loading={loading}
            error={null}
            onRetry={refreshAll}
          />
          <AskMatchPanel
            entries={askEntries}
            loading={askLoading}
            error={askError}
            onAsk={ask}
          />
        </div>

        <aside className="match-sidebar">
          <PredictionPanel
            matchId={matchId}
            scorecard={scorecard}
            onPredicted={() => void refreshLeaderboard()}
          />
          <Leaderboard entries={leaderboard} loading={loading} currentUserId={user?.id} />
          <ChatPanel
            messages={messages}
            currentUserId={user?.id}
            connectionState={connectionState}
            loading={chatLoading}
            sending={chatSending}
            error={chatError}
            canSend={isAuthenticated}
            onSend={sendMessage}
            onRetryHistory={refreshChat}
          />
        </aside>
      </div>
    </section>
  );
}

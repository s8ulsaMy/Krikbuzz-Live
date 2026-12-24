import { ErrorBanner } from '../ErrorBanner.jsx';
import { LoadingSpinner } from '../LoadingSpinner.jsx';
import { ChatComposer } from './ChatComposer.jsx';
import { ChatConnectionStatus } from './ChatConnectionStatus.jsx';
import { ChatMessage } from './ChatMessage.jsx';

export function ChatPanel({
  messages = [],
  currentUserId = null,
  connectionState = 'DISCONNECTED',
  loading = false,
  sending = false,
  error = null,
  canSend = false,
  onSend,
  onRetryHistory,
}) {
  return (
    <section className="card" aria-label="Live Fan Chat">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
        <h2 className="card-title" style={{ margin: 0 }}>
          Fan Chat
        </h2>
        <ChatConnectionStatus connectionState={connectionState} />
      </div>

      {error && (
        <div style={{ marginBottom: '0.75rem' }}>
          <ErrorBanner message={error} onRetry={onRetryHistory} />
        </div>
      )}

      {loading ? (
        <LoadingSpinner label="Loading chat messages..." />
      ) : messages.length === 0 ? (
        <p className="muted">No messages yet. Start the conversation!</p>
      ) : (
        <ul
          style={{
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            maxHeight: '320px',
            overflowY: 'auto',
          }}
        >
          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} isOwn={Boolean(currentUserId && msg.userId === currentUserId)} />
          ))}
        </ul>
      )}

      <ChatComposer onSend={onSend} disabled={!canSend} sending={sending} />
    </section>
  );
}

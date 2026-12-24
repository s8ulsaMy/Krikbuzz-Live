export function ChatMessage({ message, isOwn = false }) {
  const timeLabel = message.createdAt
    ? new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <li
      style={{
        listStyle: 'none',
        padding: '0.5rem 0.75rem',
        borderRadius: '8px',
        background: isOwn ? 'rgba(34, 197, 94, 0.12)' : 'var(--surface-elevated)',
        border: '1px solid var(--border)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.78rem' }}>
        <strong>{message.userName}</strong>
        <time className="muted" dateTime={message.createdAt}>
          {timeLabel}
        </time>
      </div>
      <p style={{ margin: '0.25rem 0 0', wordBreak: 'break-word' }}>{message.text}</p>
    </li>
  );
}

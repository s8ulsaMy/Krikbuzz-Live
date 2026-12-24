export function ChatConnectionStatus({ connectionState }) {
  const labelMap = {
    CONNECTED: 'Live Chat Connected',
    CONNECTING: 'Connecting Chat...',
    RECONNECTING: 'Reconnecting Chat...',
    DISCONNECTED: 'Chat Offline',
    ERROR: 'Chat Connection Error',
  };

  return (
    <span className="muted" aria-live="polite" style={{ fontSize: '0.78rem' }}>
      {labelMap[connectionState] || connectionState}
    </span>
  );
}

const STATE_CONFIG = {
  CONNECTED: { label: 'Live WS', pillClass: 'connected' },
  CONNECTING: { label: 'Connecting...', pillClass: 'checking' },
  RECONNECTING: { label: 'Reconnecting...', pillClass: 'reconnecting' },
  DISCONNECTED: { label: 'Offline', pillClass: 'disconnected' },
  ERROR: { label: 'WS Error', pillClass: 'disconnected' },
};

export function ConnectionIndicator({ state = 'DISCONNECTED' }) {
  const cfg = STATE_CONFIG[state] || STATE_CONFIG.DISCONNECTED;
  return (
    <span className={`status-pill ${cfg.pillClass}`} aria-live="polite" data-testid="ws-status">
      <span className="status-dot" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

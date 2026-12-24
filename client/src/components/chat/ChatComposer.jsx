import { useState } from 'react';

export function ChatComposer({ onSend, disabled = false, sending = false }) {
  const [text, setText] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || disabled || sending) return;

    const result = await onSend(trimmed);
    if (result?.ok) {
      setText('');
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
      <label htmlFor="chat-composer-input" className="muted" style={{ position: 'absolute', left: '-9999px' }}>
        Send a fan chat message
      </label>
      <input
        id="chat-composer-input"
        type="text"
        value={text}
        maxLength={500}
        disabled={disabled || sending}
        onChange={(e) => setText(e.target.value)}
        placeholder={disabled ? 'Sign in to join fan chat' : 'Cheer for your team...'}
        aria-label="Fan chat message"
        style={{
          flex: 1,
          padding: '0.5rem 0.75rem',
          borderRadius: '8px',
          border: '1px solid var(--border)',
          background: 'var(--bg)',
          color: 'var(--text)',
        }}
      />
      <button type="submit" className="btn" disabled={disabled || sending || !text.trim()}>
        {sending ? 'Sending...' : 'Send'}
      </button>
    </form>
  );
}

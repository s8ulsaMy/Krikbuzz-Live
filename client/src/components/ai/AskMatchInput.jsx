import { useState } from 'react';

export function AskMatchInput({ onAsk, loading = false }) {
  const [question, setQuestion] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    const res = await onAsk(trimmed);
    if (res?.ok) {
      setQuestion('');
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
      <label htmlFor="ask-match-input" className="muted" style={{ position: 'absolute', left: '-9999px' }}>
        Ask a question about the match
      </label>
      <input
        id="ask-match-input"
        type="text"
        value={question}
        maxLength={300}
        disabled={loading}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask: Who is the top scorer?"
        aria-label="Ask the Match question"
        style={{
          flex: 1,
          padding: '0.5rem 0.75rem',
          borderRadius: '8px',
          border: '1px solid var(--border)',
          background: 'var(--bg)',
          color: 'var(--text)',
        }}
      />
      <button type="submit" className="btn" disabled={loading || !question.trim()}>
        {loading ? 'Asking...' : 'Ask'}
      </button>
    </form>
  );
}

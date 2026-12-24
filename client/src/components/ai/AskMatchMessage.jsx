export function AskMatchMessage({ entry }) {
  return (
    <li
      style={{
        listStyle: 'none',
        padding: '0.6rem 0.75rem',
        borderRadius: '8px',
        background: 'var(--surface-elevated)',
        border: '1px solid var(--border)',
      }}
    >
      <p style={{ margin: 0, fontWeight: 600 }}>Q: {entry.question}</p>
      <p style={{ margin: '0.3rem 0 0' }}>{entry.answer}</p>
    </li>
  );
}

export function PredictionOption({ bucket, label, selected, disabled, onSelect }) {
  return (
    <button
      type="button"
      className={`bucket-btn ${selected ? 'selected' : ''}`}
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onSelect(bucket)}
    >
      <strong style={{ fontSize: '1rem' }}>{bucket}</strong>
      <span className="muted" style={{ fontSize: '0.72rem' }}>
        {label}
      </span>
    </button>
  );
}

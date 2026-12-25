import { BallEventBadge } from './BallEventBadge.jsx';

export function BallItem({ ball }) {
  const overLabel =
    ball.legalBallNumber != null
      ? `${ball.overNumber - 1}.${ball.legalBallNumber}`
      : `${ball.overNumber - 1}.*`;

  const description = ball.isWicket
    ? `Wicket! (${ball.wicketType || 'OUT'})`
    : ball.extraType
      ? `${ball.extraType.replace('_', ' ')} (+${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'})`
      : ball.batterRuns === 0
        ? 'Dot ball'
        : `${ball.batterRuns} run${ball.batterRuns === 1 ? '' : 's'}`;

  return (
    <li className="ball-item" data-testid={`ball-seq-${ball.seq}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
        <BallEventBadge ball={ball} />
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
            Over {overLabel} · {description}
          </div>
          <div className="muted" style={{ fontSize: '0.75rem' }}>
            Seq #{ball.seq} · Delivery {ball.deliveryNumber}
          </div>
        </div>
      </div>
    </li>
  );
}

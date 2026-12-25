export function Leaderboard({ entries = [], loading = false, currentUserId = null }) {
  return (
    <section className="card" aria-label="Match Leaderboard">
      <div className="card-header">
        <h2 className="card-title">Live Leaderboard</h2>
        <span className="muted">{entries.length} ranked</span>
      </div>

      {loading && entries.length === 0 ? (
        <div className="skeleton" style={{ height: '5rem' }} />
      ) : entries.length === 0 ? (
        <p className="muted">No scored predictions yet. Submit a prediction to climb the board!</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Fan</th>
                <th className="num">Pts</th>
                <th className="num">Exact</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((row) => {
                const isMe = Boolean(currentUserId && row.userId === currentUserId);
                return (
                  <tr
                    key={row.userId}
                    style={isMe ? { background: 'var(--accent-soft)' } : undefined}
                  >
                    <td>#{row.rank}</td>
                    <td>
                      <strong>{row.name}</strong>
                      {isMe ? ' (You)' : ''}
                    </td>
                    <td className="num">
                      <strong>{row.points}</strong>
                    </td>
                    <td className="num">{row.correctPredictions}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

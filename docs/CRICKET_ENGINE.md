# Krikbuzz Live — Cricket Engine (`docs/CRICKET_ENGINE.md`)

The cricket domain engine lives in `server/src/cricket/` as pure, PostgreSQL-free ES Module functions.

## 1. Delivery Types & Legal/Illegal Handling
- **Normal Deliveries**: Dot (`0`), Single (`1`), Double (`2`), Triple (`3`), Four (`4`), Six (`6`). Always `isLegal: true`, consuming `legalBallNumber` (`1..6`).
- **Extras**:
  - `WIDE`: `isLegal: false`, `legalBallNumber: null`, `batterRuns: 0`, `extraRuns >= 1`.
  - `NO_BALL`: `isLegal: false`, `legalBallNumber: null`, `extraRuns: 1`, optional `batterRuns >= 0`.
  - `BYE` / `LEG_BYE`: `isLegal: true`, `batterRuns: 0`, `extraRuns >= 1`.
  - `PENALTY`: `isLegal: true`, `batterRuns: 0`.
- **Wickets**: `BOWLED`, `CAUGHT`, `CAUGHT_AND_BOWLED`, `LBW`, `RUN_OUT`, `STUMPED`, `HIT_WICKET`.
  - On `NO_BALL`, only `RUN_OUT` is allowed.
  - On `WIDE`, only `STUMPED`, `RUN_OUT`, and `HIT_WICKET` are allowed.
  - `dismissedPlayerId` must be `strikerId` (or `nonStrikerId` for `RUN_OUT`).

## 2. Score Calculations
- **Total Runs**: Sum of `totalRuns` (`batterRuns + extraRuns`).
- **Overs Display**: Integer arithmetic `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)` (e.g., `47` legal balls = `7.5`).
- **Run Rate**: `legalBalls === 0 ? 0 : Number(((totalRuns * 6) / legalBalls).toFixed(2))`.
- **Batting & Bowling Stats**: Derived directly from persisted `Ball` rows (`computeScoreboardFromBalls`).

## 3. Strike Rotation, Over Boundaries & Innings Lifecycle
- **Strike Rotation**: Rotates on odd completed runs (`batterRuns` on normal/no-ball, `bye`/`leg-bye` `extraRuns`, `extraRuns - 1` on wide).
- **Over Completion**: After `6` legal balls, the current `MatchOver` becomes `COMPLETED`, strike rotates once for end-of-over, and a new bowler (different from previous over when available) is selected.
- **Innings Completion**: Ends at `10` wickets or `20` overs (`120` legal balls). Unused `OPEN` overs are marked `CANCELLED`, `Match.currentInnings` increments, batting/bowling teams alternate, and a new `Innings` + Over 1 (`OPEN`) are created while keeping `Match.status = LIVE` and `Match.lastBallSeq` monotonic.

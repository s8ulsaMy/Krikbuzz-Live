export function createDeadlineScheduler({
  intervalMs = 2000,
  maxAllowedGapMs = 3000,
  onTick,
  logger,
}) {
  let stopped = false;
  let timer = null;
  let inFlightPromise = null;
  let lastCommittedAt = null;
  const commitIntervalsMs = [];

  const scheduleNext = (delayMs) => {
    if (stopped) return;
    timer = setTimeout(runOnce, Math.max(0, delayMs));
    timer.unref?.();
  };

  const runOnce = async () => {
    if (stopped || inFlightPromise) return;

    const tickStart = Date.now();
    inFlightPromise = (async () => {
      try {
        const result = await onTick();
        if (result?.committed) {
          const committedAt = Date.now();
          if (lastCommittedAt !== null) {
            const gapMs = committedAt - lastCommittedAt;
            commitIntervalsMs.push(gapMs);
            if (gapMs > maxAllowedGapMs) {
              logger?.warn('Simulator delivery interval exceeded target threshold', {
                gapMs,
                maxAllowedGapMs,
              });
            }
          }
          lastCommittedAt = committedAt;
        }
      } catch (err) {
        logger?.error('Simulator tick failed', { message: err.message });
      } finally {
        inFlightPromise = null;
        if (!stopped) {
          const elapsed = Date.now() - tickStart;
          const remaining = Math.max(0, intervalMs - elapsed);
          scheduleNext(remaining);
        }
      }
    })();

    await inFlightPromise;
  };

  const start = () => {
    if (stopped) return;
    scheduleNext(0);
  };

  const stop = async () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlightPromise) {
      await inFlightPromise;
    }
  };

  return {
    start,
    stop,
    getMetrics: () => ({
      commitIntervalsMs: [...commitIntervalsMs],
      lastCommittedAt,
    }),
  };
}

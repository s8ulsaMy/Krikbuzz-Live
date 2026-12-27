import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeadlineScheduler } from '../../src/simulator/simulator.scheduler.js';

describe('Simulator Deadline Scheduler', () => {
  it('applies safety margin to 3000ms cadence so commit intervals stay <= 3000ms without overlap', async () => {
    let active = 0;
    let maxActive = 0;
    let ticks = 0;

    const scheduler = createDeadlineScheduler({
      intervalMs: 3000,
      maxAllowedGapMs: 3000,
      safetyMarginMs: 200,
      onTick: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        ticks += 1;
        await new Promise((r) => setTimeout(r, 25));
        active -= 1;
        return { committed: true };
      },
    });

    scheduler.start();
    await new Promise((r) => setTimeout(r, 3100));
    await scheduler.stop();

    const { commitIntervalsMs } = scheduler.getMetrics();
    assert.equal(maxActive, 1);
    assert.ok(ticks >= 2, `expected at least 2 ticks, got ${ticks}`);
    assert.ok(commitIntervalsMs.length >= 1);
    for (const gap of commitIntervalsMs) {
      assert.ok(gap <= 3000, `expected commit interval <= 3000ms, got ${gap}ms`);
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMatchWebSocketClient,
  getLastSeqStorageKey,
  WS_CONNECTION_STATES,
} from '../../../client/src/services/websocket.service.js';
import { formatBallWsEvent } from '../../src/websocket/replay.service.js';
import { buildNotificationEnvelope } from '../../src/events/outbox-dispatcher.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

describe('Phase 5 Unit: Replay Formatting & Frontend WebSocket Service', () => {
  it('formats authoritative Ball record into exact WS contract', () => {
    const now = new Date('2026-12-24T00:00:00.000Z');
    const event = formatBallWsEvent({
      seq: 105,
      matchId: 'demo',
      innings: { inningsNumber: 1 },
      overNumber: 12,
      deliveryNumber: 3,
      batterRuns: 4,
      extraRuns: 0,
      totalRuns: 4,
      isLegal: true,
      isWicket: false,
      extraType: null,
      wicketType: null,
      strikerId: 'p1',
      bowlerId: 'p2',
      createdAt: now,
    });

    assert.deepEqual(event, {
      type: 'ball',
      seq: 105,
      matchId: 'demo',
      innings: 1,
      over: 12,
      delivery: 3,
      batterRuns: 4,
      extraRuns: 0,
      totalRuns: 4,
      isLegal: true,
      isWicket: false,
      extraType: null,
      wicketType: null,
      strikerId: 'p1',
      bowlerId: 'p2',
      createdAt: '2026-12-24T00:00:00.000Z',
    });
  });

  it('builds deterministic Redis notification envelope from OutboxEvent', () => {
    const env = buildNotificationEnvelope({
      eventType: 'ball.created',
      aggregateId: 'demo',
      aggregateSeq: 42,
      eventKey: 'ball:demo:42',
    });
    assert.deepEqual(env, {
      type: 'ball.created',
      matchId: 'demo',
      seq: 42,
      eventKey: 'ball:demo:42',
    });
  });

  it('handles deduplication, sequence gap recovery, persistence, exponential backoff, and dispose', async () => {
    const sockets = [];
    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.closed = false;
        sockets.push(this);
      }
      close() {
        this.closed = true;
      }
    }

    const scheduledTimers = [];
    const fakeSetTimeout = (fn, delay) => {
      const id = scheduledTimers.length + 1;
      scheduledTimers.push({ id, fn, delay, cleared: false });
      return id;
    };
    const fakeClearTimeout = (id) => {
      const t = scheduledTimers.find((x) => x.id === id);
      if (t) t.cleared = true;
    };

    const storage = createMemoryStorage();
    const received = [];
    const states = [];
    const fetchCalls = [];

    const client = createMatchWebSocketClient({
      matchId: 'demo',
      storage,
      WebSocketImpl: FakeWebSocket,
      setTimeoutFn: fakeSetTimeout,
      clearTimeoutFn: fakeClearTimeout,
      randomFn: () => 0,
      fetchBallsSince: async (matchId, since) => {
        fetchCalls.push({ matchId, since });
        return [
          { type: 'ball', matchId: 'demo', seq: 2, totalRuns: 1 },
          { type: 'ball', matchId: 'demo', seq: 3, totalRuns: 4 },
        ];
      },
      onBall: (b) => received.push(b.seq),
      onStateChange: (s) => states.push(s),
    });

    client.connect();
    assert.equal(sockets.length, 1);
    assert.ok(sockets[0].url.includes('matchId=demo&since=0'));
    sockets[0].onopen();
    assert.equal(client.getState(), WS_CONNECTION_STATES.CONNECTED);

    // Deliver seq 1
    await sockets[0].onmessage({
      data: JSON.stringify({ type: 'ball', matchId: 'demo', seq: 1 }),
    });
    // Duplicate seq 1 ignored
    await sockets[0].onmessage({
      data: JSON.stringify({ type: 'ball', matchId: 'demo', seq: 1 }),
    });
    // Gap: seq 4 arrives when lastSeq=1 -> triggers recovery for 2, 3 then delivers 4
    await sockets[0].onmessage({
      data: JSON.stringify({ type: 'ball', matchId: 'demo', seq: 4 }),
    });

    assert.deepEqual(received, [1, 2, 3, 4]);
    assert.equal(fetchCalls.length, 1);
    assert.deepEqual(fetchCalls[0], { matchId: 'demo', since: 1 });
    assert.equal(storage.getItem(getLastSeqStorageKey('demo')), '4');

    // Unexpected close triggers exponential backoff reconnect
    sockets[0].onclose();
    assert.equal(client.getState(), WS_CONNECTION_STATES.RECONNECTING);
    assert.equal(scheduledTimers.length, 1);
    assert.equal(scheduledTimers[0].delay, 1000);

    scheduledTimers[0].fn();
    assert.equal(sockets.length, 2);
    assert.ok(sockets[1].url.includes('since=4'));

    // Second unexpected close doubles backoff
    sockets[1].onclose();
    assert.equal(scheduledTimers.length, 2);
    assert.equal(scheduledTimers[1].delay, 2000);

    // Manual dispose stops reconnecting
    client.dispose();
    assert.equal(client.getState(), WS_CONNECTION_STATES.DISCONNECTED);
    assert.equal(scheduledTimers[1].cleared, true);
  });
});

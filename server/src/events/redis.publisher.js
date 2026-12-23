import { createManagedRedisClient } from '../config/redis.js';

export function getMatchEventsChannel(matchId) {
  return `krikbuzz:match:${matchId}:events`;
}

export function createRedisPublisher({ url, logger }) {
  const client = createManagedRedisClient({ url, name: 'publisher', logger });

  const connect = async () => {
    if (!client.isOpen) {
      await client.connect();
    }
  };

  const publishMatchNotification = async (matchId, envelope) => {
    if (!client.isReady) {
      throw new Error('Redis publisher is not ready');
    }
    const channel = getMatchEventsChannel(matchId);
    const payload = JSON.stringify(envelope);
    const start = performance.now();
    const receivers = await client.publish(channel, payload);
    const publishDurationMs = Number((performance.now() - start).toFixed(2));
    return { channel, receivers, publishDurationMs };
  };

  const close = async () => {
    if (client.isOpen) {
      await client.quit();
    }
  };

  return {
    client,
    connect,
    publishMatchNotification,
    close,
  };
}

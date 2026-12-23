import { createManagedRedisClient } from '../config/redis.js';

const MATCH_CHANNEL_PATTERN = 'krikbuzz:match:*:events';

export function extractMatchIdFromChannel(channel) {
  const prefix = 'krikbuzz:match:';
  const suffix = ':events';
  if (!channel.startsWith(prefix) || !channel.endsWith(suffix)) {
    return null;
  }
  return channel.slice(prefix.length, channel.length - suffix.length) || null;
}

export function createRedisSubscriber({ url, logger, onMessage, onReconnect }) {
  const client = createManagedRedisClient({ url, name: 'subscriber', logger });
  let connectedOnce = false;
  let subscribed = false;

  const messageHandler = (message, channel) => {
    const matchId = extractMatchIdFromChannel(channel);
    if (!matchId) return;

    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch {
      logger?.warn('Ignoring malformed Redis notification JSON', { channel });
      return;
    }

    onMessage?.(matchId, parsed, channel);
  };

  client.on('ready', () => {
    if (connectedOnce) {
      logger?.info('Redis subscriber reconnected; triggering room catch-up');
      onReconnect?.();
    }
    connectedOnce = true;
  });

  const connectAndSubscribe = async () => {
    if (!client.isOpen) {
      await client.connect();
    }
    if (!subscribed) {
      await client.pSubscribe(MATCH_CHANNEL_PATTERN, messageHandler);
      subscribed = true;
    }
  };

  const close = async () => {
    if (client.isOpen) {
      if (subscribed) {
        await client.pUnsubscribe(MATCH_CHANNEL_PATTERN).catch(() => {});
        subscribed = false;
      }
      await client.quit();
    }
  };

  return {
    client,
    connectAndSubscribe,
    close,
  };
}

import { createRedisSubscriber } from './redis.subscriber.js';

export function createMatchEventBus({ url, enabled = true, logger }) {
  const listenersByMatch = new Map();
  let subscriber = null;
  let reconnectCallbacks = new Set();

  const dispatchNotification = (matchId, notification) => {
    const listeners = listenersByMatch.get(matchId);
    if (!listeners || listeners.size === 0) return;

    for (const handler of listeners) {
      try {
        handler(notification);
      } catch (err) {
        logger?.error('Error in match event bus listener', {
          matchId,
          message: err.message,
        });
      }
    }
  };

  if (enabled) {
    subscriber = createRedisSubscriber({
      url,
      logger,
      onMessage: dispatchNotification,
      onReconnect: () => {
        for (const cb of reconnectCallbacks) {
          try {
            cb();
          } catch (err) {
            logger?.error('Error in Redis reconnect callback', { message: err.message });
          }
        }
      },
    });
  }

  const start = async () => {
    if (!subscriber) return;
    await subscriber.connectAndSubscribe();
  };

  const subscribeMatch = (matchId, handler) => {
    if (!listenersByMatch.has(matchId)) {
      listenersByMatch.set(matchId, new Set());
    }
    listenersByMatch.get(matchId).add(handler);
    return () => {
      const set = listenersByMatch.get(matchId);
      if (!set) return;
      set.delete(handler);
      if (set.size === 0) {
        listenersByMatch.delete(matchId);
      }
    };
  };

  const onReconnect = (cb) => {
    reconnectCallbacks.add(cb);
    return () => reconnectCallbacks.delete(cb);
  };

  const close = async () => {
    listenersByMatch.clear();
    reconnectCallbacks.clear();
    if (subscriber) {
      await subscriber.close();
    }
  };

  return {
    enabled,
    subscriber,
    start,
    subscribeMatch,
    dispatchNotification,
    onReconnect,
    close,
  };
}

import { createMatchRoom } from './match.room.js';

export function createMatchRoomManager({
  eventBus,
  connectionManager,
  batchSize,
  logger,
}) {
  const rooms = new Map();
  const unsubscribers = new Map();

  const getOrCreateRoom = (matchId) => {
    if (rooms.has(matchId)) {
      return rooms.get(matchId);
    }

    const room = createMatchRoom({
      matchId,
      connectionManager,
      batchSize,
      logger,
    });
    rooms.set(matchId, room);

    if (eventBus) {
      const unsub = eventBus.subscribeMatch(matchId, (notification) => {
        if (notification?.type === 'leaderboard.updated') {
          room.broadcastNotification({
            type: 'leaderboard',
            matchId,
            innings: notification.innings ?? null,
            over: notification.over ?? null,
          });
          return;
        }
        if (notification?.type === 'chat.created') {
          room.notifyChat();
          return;
        }
        if (notification?.type === 'commentary.generated') {
          room.notifyCommentary();
          return;
        }
        room.notify();
      });
      unsubscribers.set(matchId, unsub);
    }

    return room;
  };

  const subscribeClient = (conn) => {
    const room = getOrCreateRoom(conn.matchId);
    room.addClient(conn);
    return room;
  };

  const unsubscribeClient = (conn) => {
    const room = rooms.get(conn.matchId);
    if (!room) return;
    room.removeClient(conn);
    if (room.isEmpty()) {
      const unsub = unsubscribers.get(conn.matchId);
      unsub?.();
      unsubscribers.delete(conn.matchId);
      rooms.delete(conn.matchId);
    }
  };

  const notifyAllRooms = () => {
    for (const room of rooms.values()) {
      room.notify();
    }
  };

  const unsubscribeReconnect = eventBus?.onReconnect?.(notifyAllRooms);

  const close = () => {
    unsubscribeReconnect?.();
    for (const unsub of unsubscribers.values()) {
      unsub();
    }
    unsubscribers.clear();
    rooms.clear();
  };

  return {
    rooms,
    subscribeClient,
    unsubscribeClient,
    notifyAllRooms,
    close,
  };
}

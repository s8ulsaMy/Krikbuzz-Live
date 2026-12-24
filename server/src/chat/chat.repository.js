import { getPrismaClient } from '../config/prisma.js';
import { NotFoundError } from '../utils/errors.js';

export async function persistApprovedChatMessage({ matchId, userId, text }) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT id, "lastChatSeq"
      FROM "Match"
      WHERE id = ${matchId}
      FOR UPDATE
    `;

    const match = lockedRows[0];
    if (!match) {
      throw new NotFoundError(`Match "${matchId}" not found`);
    }

    const nextSeq = match.lastChatSeq + 1;

    const saved = await tx.chatMessage.create({
      data: {
        matchId,
        userId,
        seq: nextSeq,
        text,
      },
      select: {
        id: true,
        matchId: true,
        userId: true,
        seq: true,
        text: true,
        createdAt: true,
        user: {
          select: {
            name: true,
          },
        },
      },
    });

    await tx.match.update({
      where: { id: matchId },
      data: { lastChatSeq: nextSeq },
    });

    await tx.outboxEvent.create({
      data: {
        eventKey: `chat:${matchId}:${nextSeq}`,
        aggregateType: 'MATCH_CHAT',
        aggregateId: matchId,
        aggregateSeq: nextSeq,
        eventType: 'chat.created',
        status: 'PENDING',
        payload: {
          messageId: saved.id,
          seq: nextSeq,
        },
      },
    });

    return saved;
  });
}

export async function getChatHistory({ matchId, cursor = null, limit = 50 }) {
  const prisma = getPrismaClient();
  const rows = await prisma.chatMessage.findMany({
    where: {
      matchId,
      ...(cursor !== null ? { seq: { lt: cursor } } : {}),
    },
    orderBy: { seq: 'desc' },
    take: limit + 1,
    select: {
      id: true,
      matchId: true,
      userId: true,
      seq: true,
      text: true,
      createdAt: true,
      user: {
        select: {
          name: true,
        },
      },
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  page.reverse(); // chronological order (seq ASC)

  const nextCursor = hasMore && page.length > 0 ? page[0].seq : null;

  return {
    messages: page,
    nextCursor,
  };
}

export function fetchChatMessagesAfterSeq(matchId, afterSeq, limit = 100) {
  const prisma = getPrismaClient();
  return prisma.chatMessage.findMany({
    where: {
      matchId,
      seq: { gt: afterSeq },
    },
    orderBy: { seq: 'asc' },
    take: limit,
    select: {
      id: true,
      matchId: true,
      userId: true,
      seq: true,
      text: true,
      createdAt: true,
      user: {
        select: {
          name: true,
        },
      },
    },
  });
}

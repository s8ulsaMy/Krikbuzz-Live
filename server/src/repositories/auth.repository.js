import { getPrismaClient } from '../config/prisma.js';

export function findUserByEmail(email) {
  const prisma = getPrismaClient();
  return prisma.user.findUnique({
    where: { email },
  });
}

export function findUserById(id) {
  const prisma = getPrismaClient();
  return prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

export function createFanUser({ name, email, passwordHash }) {
  const prisma = getPrismaClient();
  return prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: 'FAN',
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });
}

export function createAdminUser({ name, email, passwordHash }) {
  const prisma = getPrismaClient();
  return prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: 'ADMIN',
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });
}

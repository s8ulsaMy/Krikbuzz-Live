import { createClient } from 'redis';

export function sanitizeRedisUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.hostname}:${parsed.port || (parsed.protocol === 'rediss:' ? '6380' : '6379')}`;
  } catch {
    return 'redis://<invalid>';
  }
}

export function createManagedRedisClient({ url, name = 'redis', logger }) {
  const safeTarget = sanitizeRedisUrl(url);
  const isTls = url.startsWith('rediss://');

  const client = createClient({
    url,
    socket: {
      tls: isTls,
      reconnectStrategy: (retries) => Math.min(100 * Math.pow(1.5, Math.min(retries, 10)), 3000),
    },
  });

  client.on('error', (err) => {
    logger?.warn(`Redis ${name} client error`, { target: safeTarget, message: err.message });
  });

  client.on('reconnecting', () => {
    logger?.info(`Redis ${name} client reconnecting`, { target: safeTarget });
  });

  client.on('ready', () => {
    logger?.info(`Redis ${name} client ready`, { target: safeTarget });
  });

  return client;
}

export async function checkRedisHealth(client) {
  if (!client || !client.isReady) {
    return { status: 'error', message: 'Redis client not ready' };
  }
  try {
    const pong = await client.ping();
    return pong === 'PONG' ? { status: 'ok' } : { status: 'error', message: `Unexpected ping: ${pong}` };
  } catch (err) {
    return { status: 'error', message: err.message };
  }
}

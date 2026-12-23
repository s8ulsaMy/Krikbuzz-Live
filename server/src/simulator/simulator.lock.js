import pg from 'pg';

const { Client } = pg;

export const DEFAULT_SIMULATOR_LOCK_ID = 73849201;

export async function acquireProducerLock(
  connectionString,
  lockId = DEFAULT_SIMULATOR_LOCK_ID
) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to acquire simulator advisory lock');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const res = await client.query('SELECT pg_try_advisory_lock($1) AS acquired', [lockId]);
    const acquired = Boolean(res.rows[0]?.acquired);

    if (!acquired) {
      await client.end();
      return { acquired: false, release: async () => {} };
    }

    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [lockId]);
      } finally {
        await client.end();
      }
    };

    return { acquired: true, release };
  } catch (err) {
    await client.end().catch(() => {});
    throw err;
  }
}

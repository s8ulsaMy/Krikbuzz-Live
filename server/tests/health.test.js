import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';
import { createServer } from '../src/server.js';

describe('Health endpoint', () => {
  let serverInstance;
  let baseUrl;

  before(async () => {
    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    serverInstance = createServer(config);
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await serverInstance.shutdown('test');
  });

  it('GET /api/health returns exact { status: "ok" }', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body, { status: 'ok' });
  });

  it('unknown route returns 404 JSON', async () => {
    const response = await fetch(`${baseUrl}/api/non-existent`);
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.error, 'Not Found');
  });
});

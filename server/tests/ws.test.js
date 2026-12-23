import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { parseEnv } from '../src/config/env.js';
import { createServer } from '../src/server.js';

function connectWebSocket(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);

    const onOpen = () => {
      cleanup();
      resolve(ws);
    };

    const onError = (err) => {
      cleanup();
      reject(err);
    };

    const onUnexpectedResponse = (_req, res) => {
      cleanup();
      const err = new Error(`Unexpected server response: ${res.statusCode}`);
      err.statusCode = res.statusCode;
      reject(err);
    };

    const cleanup = () => {
      ws.off('open', onOpen);
      ws.off('error', onError);
      ws.off('unexpected-response', onUnexpectedResponse);
    };

    ws.on('open', onOpen);
    ws.on('error', onError);
    ws.on('unexpected-response', onUnexpectedResponse);
  });
}

describe('WebSocket handshake & query validation', () => {
  let serverInstance;
  let wsBaseUrl;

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
    wsBaseUrl = `ws://127.0.0.1:${port}`;
  });

  after(async () => {
    await serverInstance.shutdown('test');
  });

  it('accepts valid /ws?matchId=demo&since=0 handshake', async () => {
    const ws = await connectWebSocket(`${wsBaseUrl}/ws?matchId=demo&since=0`);
    assert.equal(ws.readyState, WebSocket.OPEN);
    assert.equal(serverInstance.wsManager.clients.size, 1);

    await new Promise((resolve) => {
      ws.once('close', resolve);
      ws.close();
    });
  });

  it('accepts /ws?matchId=demo with default since=0', async () => {
    const ws = await connectWebSocket(`${wsBaseUrl}/ws?matchId=demo`);
    assert.equal(ws.readyState, WebSocket.OPEN);

    await new Promise((resolve) => {
      ws.once('close', resolve);
      ws.close();
    });
  });

  it('rejects missing matchId with 400', async () => {
    await assert.rejects(
      () => connectWebSocket(`${wsBaseUrl}/ws?since=0`),
      (err) => err.statusCode === 400
    );
  });

  it('rejects negative since with 400', async () => {
    await assert.rejects(
      () => connectWebSocket(`${wsBaseUrl}/ws?matchId=demo&since=-1`),
      (err) => err.statusCode === 400
    );
  });

  it('rejects non-integer since with 400', async () => {
    await assert.rejects(
      () => connectWebSocket(`${wsBaseUrl}/ws?matchId=demo&since=abc`),
      (err) => err.statusCode === 400
    );
  });

  it('rejects unknown WebSocket path with 404', async () => {
    await assert.rejects(
      () => connectWebSocket(`${wsBaseUrl}/unknown?matchId=demo&since=0`),
      (err) => err.statusCode === 404
    );
  });
});

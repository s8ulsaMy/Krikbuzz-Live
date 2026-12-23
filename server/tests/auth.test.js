import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { parseEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/prisma.js';
import apiRoutes from '../src/routes/index.js';
import { requireAuth } from '../src/middleware/auth.middleware.js';
import { requireRole } from '../src/middleware/role.middleware.js';
import { notFoundHandler } from '../src/middleware/notFound.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { createLogger } from '../src/utils/logger.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { bootstrapAdmin } from '../../scripts/create-admin.mjs';

describe('Authentication, JWT, RBAC & Admin Bootstrap', () => {
  let prisma;
  let httpServer;
  let baseUrl;
  let config;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const createdEmails = [];
  const logMessages = [];

  const testLogger = {
    debug: (m, meta) => logMessages.push(JSON.stringify({ m, meta })),
    info: (m, meta) => logMessages.push(JSON.stringify({ m, meta })),
    warn: (m, meta) => logMessages.push(JSON.stringify({ m, meta })),
    error: (m, meta) => logMessages.push(JSON.stringify({ m, meta })),
  };

  before(async () => {
    config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
    });

    prisma = await connectDatabase();

    const app = express();
    app.use(express.json());
    app.use('/api', apiRoutes);
    app.get('/api/test-rbac/fan', requireAuth, requireRole('FAN', 'ADMIN'), (req, res) => {
      res.status(200).json({ ok: true, user: req.user });
    });
    app.get('/api/test-rbac/admin', requireAuth, requireRole('ADMIN'), (req, res) => {
      res.status(200).json({ ok: true, user: req.user });
    });
    app.use(notFoundHandler);
    app.use(createErrorHandler(testLogger || createLogger('error'), false));

    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (prisma && createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await disconnectDatabase();
  });

  describe('POST /api/auth/signup', () => {
    const email = `fan-${suffix}@example.com`;
    const password = 'StrongPassword123!';
    createdEmails.push(email);

    it('creates a FAN account, hashes password with bcrypt, and omits passwordHash', async () => {
      const res = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name: '  Demo Fan  ' }),
      });

      assert.equal(res.status, 201);
      const body = await res.json();
      assert.ok(typeof body.token === 'string' && body.token.length > 20);
      assert.equal(body.user.email, email);
      assert.equal(body.user.name, 'Demo Fan');
      assert.equal(body.user.role, 'fan');
      assert.equal('passwordHash' in body.user, false);

      const dbUser = await prisma.user.findUnique({ where: { email } });
      assert.ok(dbUser);
      assert.equal(dbUser.role, 'FAN');
      assert.ok(dbUser.passwordHash.startsWith('$2'));
      assert.notEqual(dbUser.passwordHash, password);
    });

    it('rejects duplicate and case-insensitive duplicate emails with 409', async () => {
      const res1 = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name: 'Dup Fan' }),
      });
      assert.equal(res1.status, 409);

      const res2 = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.toUpperCase(), password, name: 'Dup Case' }),
      });
      assert.equal(res2.status, 409);
    });

    it('rejects invalid signup inputs, >72 byte passwords, ADMIN role, and extra fields', async () => {
      const invalidPayloads = [
        { email: 'not-an-email', password, name: 'Fan' },
        { email: `noname-${suffix}@example.com`, password, name: '   ' },
        { email: `nopass-${suffix}@example.com`, name: 'Fan' },
        { email: `weak-${suffix}@example.com`, password: 'short', name: 'Fan' },
        { email: `long-${suffix}@example.com`, password: 'a'.repeat(73), name: 'Fan' },
        { email: `admin-${suffix}@example.com`, password, name: 'Fan', role: 'ADMIN' },
        { email: `extra-${suffix}@example.com`, password, name: 'Fan', extraField: true },
      ];

      for (const payload of invalidPayloads) {
        const res = await fetch(`${baseUrl}/api/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
      }
    });
  });

  describe('POST /api/auth/login', () => {
    const email = `login-${suffix}@example.com`;
    const password = 'LoginPass123!';
    createdEmails.push(email);

    before(async () => {
      await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name: 'Login Fan' }),
      });
    });

    it('logs in with valid credentials and omits passwordHash', async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.toUpperCase(), password }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(body.token);
      assert.equal(body.user.email, email);
      assert.equal(body.user.role, 'fan');
      assert.equal('passwordHash' in body.user, false);
    });

    it('returns generic 401 for wrong password or unknown email', async () => {
      const badPass = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'WrongPassword1!' }),
      });
      assert.equal(badPass.status, 401);
      const badPassBody = await badPass.json();

      const unknownEmail = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `unknown-${suffix}@example.com`, password }),
      });
      assert.equal(unknownEmail.status, 401);
      const unknownBody = await unknownEmail.json();

      assert.equal(badPassBody.message, unknownBody.message);
    });

    it('rejects invalid email format and missing credentials with 400', async () => {
      const r1 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'bad-email', password }),
      });
      assert.equal(r1.status, 400);

      const r2 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      assert.equal(r2.status, 400);
    });
  });

  describe('JWT, requireAuth, requireRole & /api/auth/me', () => {
    const fanEmail = `jwt-fan-${suffix}@example.com`;
    const adminEmail = `jwt-admin-${suffix}@example.com`;
    const adminPass = 'AdminBootstrapPass123!';
    let fanToken;
    let adminToken;
    let fanUserId;
    let adminUserId;

    createdEmails.push(fanEmail, adminEmail);

    before(async () => {
      const fanRes = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fanEmail, password: 'FanPassword123!', name: 'JWT Fan' }),
      });
      const fanBody = await fanRes.json();
      fanToken = fanBody.token;
      fanUserId = fanBody.user.id;

      const adminResult = await bootstrapAdmin({
        email: adminEmail,
        password: adminPass,
        name: 'JWT Admin',
      });
      adminUserId = adminResult.user.id;
      adminToken = signAccessToken(adminUserId);
    });

    it('GET /api/auth/me returns safe user for valid token and 401 for missing/invalid', async () => {
      const okRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${fanToken}` },
      });
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.user.email, fanEmail);
      assert.equal(okBody.user.role, 'fan');
      assert.equal('passwordHash' in okBody.user, false);

      const missingRes = await fetch(`${baseUrl}/api/auth/me`);
      assert.equal(missingRes.status, 401);

      const malformedRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer not.a.jwt' },
      });
      assert.equal(malformedRes.status, 401);
    });

    it('rejects expired, wrong-signature, wrong-issuer, and wrong-audience tokens', async () => {
      const expiredToken = jwt.sign({}, config.JWT_SECRET, {
        algorithm: 'HS256',
        subject: fanUserId,
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
        expiresIn: -10,
      });
      const wrongSigToken = jwt.sign({}, 'different-secret-at-least-32-characters-long', {
        algorithm: 'HS256',
        subject: fanUserId,
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
        expiresIn: '1h',
      });
      const wrongIssToken = jwt.sign({}, config.JWT_SECRET, {
        algorithm: 'HS256',
        subject: fanUserId,
        issuer: 'wrong-issuer',
        audience: config.JWT_AUDIENCE,
        expiresIn: '1h',
      });
      const wrongAudToken = jwt.sign({}, config.JWT_SECRET, {
        algorithm: 'HS256',
        subject: fanUserId,
        issuer: config.JWT_ISSUER,
        audience: 'wrong-audience',
        expiresIn: '1h',
      });

      for (const token of [expiredToken, wrongSigToken, wrongIssToken, wrongAudToken]) {
        const res = await fetch(`${baseUrl}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(res.status, 401);
      }
    });

    it('enforces requireRole("ADMIN") and reflects DB role demotion immediately', async () => {
      const fanDenied = await fetch(`${baseUrl}/api/test-rbac/admin`, {
        headers: { Authorization: `Bearer ${fanToken}` },
      });
      assert.equal(fanDenied.status, 403);

      const fanAllowed = await fetch(`${baseUrl}/api/test-rbac/fan`, {
        headers: { Authorization: `Bearer ${fanToken}` },
      });
      assert.equal(fanAllowed.status, 200);

      const adminAllowed = await fetch(`${baseUrl}/api/test-rbac/admin`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminAllowed.status, 200);

      // Demote admin in PostgreSQL without invalidating token
      await prisma.user.update({
        where: { id: adminUserId },
        data: { role: 'FAN' },
      });

      const demotedDenied = await fetch(`${baseUrl}/api/test-rbac/admin`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(demotedDenied.status, 403);

      // Delete fan account and verify existing token is rejected
      await prisma.user.delete({ where: { id: fanUserId } });
      const deletedDenied = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${fanToken}` },
      });
      assert.equal(deletedDenied.status, 401);
    });
  });

  describe('Admin Bootstrap & Log Safety', () => {
    const adminEmail = `boot-admin-${suffix}@example.com`;
    const adminPass = 'BootstrapSecurePass123!';
    const fanEmail = `boot-fan-${suffix}@example.com`;
    createdEmails.push(adminEmail, fanEmail);

    it('creates admin safely, is idempotent, and refuses silent FAN promotion', async () => {
      const first = await bootstrapAdmin({
        email: adminEmail,
        password: adminPass,
        name: 'Bootstrap Admin',
      });
      assert.equal(first.status, 'created');
      assert.equal(first.user.role, 'admin');

      const dbAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
      assert.ok(dbAdmin.passwordHash.startsWith('$2'));
      assert.notEqual(dbAdmin.passwordHash, adminPass);

      const second = await bootstrapAdmin({
        email: adminEmail,
        password: adminPass,
        name: 'Bootstrap Admin',
      });
      assert.equal(second.status, 'exists');

      // Create a FAN and verify bootstrap refuses to promote silently
      await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fanEmail, password: 'FanPassword123!', name: 'Boot Fan' }),
      });

      await assert.rejects(
        () =>
          bootstrapAdmin({
            email: fanEmail,
            password: adminPass,
            name: 'Should Not Promote',
          }),
        /Silent promotion is blocked/
      );

      const stillFan = await prisma.user.findUnique({ where: { email: fanEmail } });
      assert.equal(stillFan.role, 'FAN');

      // Ensure no secrets/passwords appeared in captured logs
      const allLogs = logMessages.join('\n');
      assert.equal(allLogs.includes(adminPass), false);
      assert.equal(allLogs.includes(config.JWT_SECRET), false);
    });
  });
});

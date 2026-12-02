const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../src/config/database');
const { loginAdmin } = require('../src/controllers/authController');
const authRoutes = require('../src/routes/authRoutes');

const environmentKeys = ['ADMIN_MOBILE', 'ADMIN_PASSWORD', 'JWT_SECRET', 'JWT_EXPIRES_IN'];

function configureEnvironment(t, values) {
  const original = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  for (const key of environmentKeys) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function makeResponse() {
  return {
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
}

test('admin password login issues a JWT for the configured mobile', async (t) => {
  configureEnvironment(t, {
    ADMIN_MOBILE: '9876543210',
    ADMIN_PASSWORD: 'a-strong-admin-password',
    JWT_SECRET: 'test-jwt-secret',
  });
  const originalExecute = db.execute;
  const calls = [];
  db.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.startsWith('INSERT INTO users')) return [{ insertId: 42 }, []];
    if (sql.startsWith('SELECT id, mobile')) {
      return [[{
        id: 42,
        mobile: '9876543210',
        name: 'Admin',
        photo_uri: null,
        monthly_budget: 0,
        access_status: 'active',
      }], []];
    }
    throw new Error(`Unexpected admin login query: ${sql}`);
  };
  t.after(() => { db.execute = originalExecute; });

  const response = makeResponse();
  let failure;
  await loginAdmin(
    { body: { mobile: '9876543210', password: 'a-strong-admin-password' } },
    response,
    (error) => { failure = error; },
  );

  assert.equal(failure, undefined);
  assert.equal(response.payload.success, true);
  const tokenPayload = jwt.verify(response.payload.token, 'test-jwt-secret');
  assert.equal(tokenPayload.userId, 42);
  assert.equal(tokenPayload.mobile, '9876543210');
  assert.equal(response.payload.user.mobile, '9876543210');
  assert.equal(calls.length, 2);
});

test('admin password login rejects incorrect credentials without querying users', async (t) => {
  configureEnvironment(t, {
    ADMIN_MOBILE: '9876543210',
    ADMIN_PASSWORD: 'a-strong-admin-password',
  });
  const originalExecute = db.execute;
  db.execute = async () => { throw new Error('Database should not be queried.'); };
  t.after(() => { db.execute = originalExecute; });

  let failure;
  await loginAdmin(
    { body: { mobile: '9876543210', password: 'incorrect-password' } },
    makeResponse(),
    (error) => { failure = error; },
  );

  assert.equal(failure.status, 401);
  assert.equal(failure.message, 'Invalid admin mobile number or password.');
});

test('admin password login fails explicitly when its environment configuration is missing', async (t) => {
  configureEnvironment(t, { ADMIN_MOBILE: '9876543210' });

  let failure;
  await loginAdmin(
    { body: { mobile: '9876543210', password: 'a-strong-admin-password' } },
    makeResponse(),
    (error) => { failure = error; },
  );

  assert.equal(failure.status, 503);
  assert.equal(failure.message, 'Admin password login is not configured.');
});

test('admin login rate-limits repeated failed attempts', async (t) => {
  configureEnvironment(t, {
    ADMIN_MOBILE: '9876543210',
    ADMIN_PASSWORD: 'a-strong-admin-password',
  });
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ message: error.message });
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  }));
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}/api/auth/admin/login`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mobile: '9876543210', password: 'incorrect-password' }),
    });
    assert.equal(response.status, 401);
  }

  const blockedResponse = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mobile: '9876543210', password: 'incorrect-password' }),
  });
  assert.equal(blockedResponse.status, 429);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const {
  createPaymentRequest,
  getPaymentConfig,
  getStatus,
  startFreeTrial,
  reviewPaymentRequest,
  verifyGooglePlayPurchase,
} = require('../src/controllers/subscriptionController');
const requireActiveAccess = require('../src/middleware/requireActiveAccess');

const makeResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.payload = payload;
    return this;
  },
});

test('requires a UPI reference only and rejects immutable or client-priced fields', async () => {
  let responseError;
  await createPaymentRequest(
    {
      user: { id: 4 },
      body: { method: 'upi', reference: '123456789012', id: 4, amount: 1 },
    },
    makeResponse(),
    (error) => { responseError = error; },
  );

  assert.equal(responseError.status, 400);
  assert.match(responseError.message, /Unexpected field: id/);
});

test('stores UPI requests at the fixed lifetime price without enabling access', async (t) => {
  const originalGetConnection = db.getConnection;
  const originalUpiId = process.env.UPI_ID;
  const calls = [];
  process.env.UPI_ID = 'testingapp@upi';
  t.after(() => {
    db.getConnection = originalGetConnection;
    if (originalUpiId === undefined) {
      delete process.env.UPI_ID;
    } else {
      process.env.UPI_ID = originalUpiId;
    }
  });
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    execute: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('SELECT access_status')) {
        return [[{ access_status: 'pending' }], []];
      }
      if (sql.includes("status = 'pending'")) {
        return [[], []];
      }
      if (sql.startsWith('INSERT INTO subscription_payment_requests')) {
        return [{ insertId: 18 }, []];
      }
      if (sql.includes('WHERE id = ?')) {
        return [[{
          id: 18,
          payment_method: 'upi',
          product_id: 'testingapp_lifetime_499',
          amount: 499,
          payment_reference: '123456789012',
          verification_status: 'manual',
          status: 'pending',
          created_at: '2026-01-01 10:00:00',
          reviewed_at: null,
        }], []];
      }
      throw new Error(`Unexpected payment request query: ${sql}`);
    },
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  });

  const response = makeResponse();
  await createPaymentRequest(
    { user: { id: 4 }, body: { method: 'upi', reference: '123456789012' } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.payload.paymentRequest.amount, 499);
  assert.equal(response.payload.paymentRequest.verificationStatus, 'manual');
  assert.equal(response.payload.paymentRequest.status, 'pending');
  assert.ok(calls.some(({ sql, values }) => (
    sql.startsWith('INSERT INTO subscription_payment_requests')
    && values[3] === 499
    && values[5] === 'manual'
  )));
});

test('rejects UPI requests until a recipient ID is configured', async (t) => {
  const originalUpiId = process.env.UPI_ID;
  process.env.UPI_ID = '';
  t.after(() => {
    if (originalUpiId === undefined) {
      delete process.env.UPI_ID;
    } else {
      process.env.UPI_ID = originalUpiId;
    }
  });

  let responseError;
  await createPaymentRequest(
    { user: { id: 4 }, body: { method: 'upi', reference: '123456789012' } },
    makeResponse(),
    (error) => { responseError = error; },
  );

  assert.equal(responseError.status, 503);
  assert.match(responseError.message, /UPI payments are not configured/);
});

test('does not publish a placeholder UPI ID when payments are unconfigured', (t) => {
  const originalUpiId = process.env.UPI_ID;
  delete process.env.UPI_ID;
  t.after(() => {
    if (originalUpiId === undefined) {
      delete process.env.UPI_ID;
    } else {
      process.env.UPI_ID = originalUpiId;
    }
  });

  assert.equal(getPaymentConfig().upiId, null);
});

test('rejects subscription access when the saved token belongs to a different phone', async (t) => {
  const originalExecute = db.execute;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async () => [[{
    mobile: '9876543210',
    access_status: 'active',
  }], []];

  let responseError;
  await getStatus(
    {user: {id: 4, mobile: '7610437186'}},
    makeResponse(),
    error => { responseError = error; },
  );

  assert.equal(responseError.status, 401);
  assert.match(responseError.message, /no longer matches the account/);
});

test('blocks pending accounts from protected app data routes', async (t) => {
  const originalExecute = db.execute;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async () => [[{ access_status: 'pending' }], []];

  let responseError;
  await requireActiveAccess(
    { user: { id: 4 } },
    makeResponse(),
    (error) => { responseError = error; },
  );

  assert.equal(responseError.status, 403);
  assert.match(responseError.message, /pending payment approval/);
});

test('starts a one-time 7-day free trial for a pending account', async (t) => {
  const originalGetConnection = db.getConnection;
  const calls = [];
  t.after(() => { db.getConnection = originalGetConnection; });
  db.getConnection = async () => ({
    beginTransaction: async () => calls.push('begin'),
    execute: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FOR UPDATE')) {
        return [[{
          access_status: 'pending',
          trial_started_at: null,
          trial_active: 0,
        }], []];
      }
      if (sql.startsWith('UPDATE users')) {
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('SELECT DATE_FORMAT(trial_started_at')) {
        return [[{
          trial_started_at: '2026-01-01 10:00:00',
          trial_expires_at: '2026-01-08 10:00:00',
          trial_active: 1,
        }], []];
      }
      throw new Error(`Unexpected free-trial query: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  });

  const response = makeResponse();
  await startFreeTrial(
    { user: { id: 4 }, body: {} },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.payload.trialActive, true);
  assert.equal(response.payload.trialExpiresAt, '2026-01-08 10:00:00');
  assert.ok(calls.some((call) => (
    typeof call === 'object'
    && call.sql.includes('DATE_ADD(NOW(), INTERVAL 7 DAY)')
  )));
  assert.equal(calls[calls.length - 2], 'commit');
});

test('does not restart an expired free trial', async (t) => {
  const originalGetConnection = db.getConnection;
  t.after(() => { db.getConnection = originalGetConnection; });
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    execute: async () => [[{
      access_status: 'pending',
      trial_started_at: '2025-12-01 10:00:00',
      trial_active: 0,
    }], []],
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  });

  let responseError;
  await startFreeTrial(
    { user: { id: 4 }, body: {} },
    makeResponse(),
    (error) => { responseError = error; },
  );

  assert.equal(responseError.status, 409);
  assert.match(responseError.message, /already been used/);
});

test('allows active trial accounts through protected app data routes', async (t) => {
  const originalExecute = db.execute;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async () => [[{ access_status: 'pending', trial_active: 1 }], []];

  let continued = false;
  await requireActiveAccess(
    { user: { id: 4 } },
    makeResponse(),
    (error) => {
      if (error) {
        throw error;
      }
      continued = true;
    },
  );

  assert.equal(continued, true);
});

test('approves a verified payment and enables account access in the same transaction', async (t) => {
  const originalGetConnection = db.getConnection;
  const calls = [];
  t.after(() => { db.getConnection = originalGetConnection; });
  db.getConnection = async () => ({
    beginTransaction: async () => calls.push('begin'),
    execute: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM subscription_payment_requests WHERE id = ? FOR UPDATE')) {
        return [[{
          id: 11,
          user_id: 4,
          payment_method: 'google_play',
          verification_status: 'verified',
          status: 'pending',
        }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  });

  const response = makeResponse();
  await reviewPaymentRequest(
    {
      params: { id: '11' },
      body: { action: 'approve' },
      user: { mobile: '9111040320' },
    },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.payload.accessGranted, true);
  assert.ok(calls.some((call) => typeof call === 'object' && call.sql.includes("SET access_status = 'active'")));
  assert.equal(calls[calls.length - 2], 'commit');
});

test('does not claim Google Play verification is available without server credentials', async () => {
  const previous = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  try {
    await assert.rejects(
      verifyGooglePlayPurchase('testingapp_lifetime_499', 'purchase-token-long-enough'),
      (error) => error.status === 503 && /not configured/.test(error.message),
    );
  } finally {
    if (previous === undefined) {
      delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
    } else {
      process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE = previous;
    }
  }
});

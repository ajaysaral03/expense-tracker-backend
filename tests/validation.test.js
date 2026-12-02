const test = require('node:test');
const assert = require('node:assert/strict');
const errorHandler = require('../src/middleware/errorHandler');
const { HttpError } = require('../src/utils/errors');
const {
  isIsoDate,
  isValidMobile,
  normalizeMobile,
  validateTransaction,
} = require('../src/utils/validation');

test('returns actionable messages for expected service configuration errors', () => {
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    errorHandler(new HttpError(503, 'Admin access is not configured.'), { method: 'GET', originalUrl: '/api/admin/overview' }, response, () => {});
  } finally {
    console.error = originalError;
  }
  assert.equal(response.statusCode, 503);
  assert.equal(response.payload.message, 'Admin access is not configured.');
});

test('does not expose unexpected server error messages', () => {
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    errorHandler(new Error('database connection detail'), { method: 'GET', originalUrl: '/api/admin/overview' }, response, () => {});
  } finally {
    console.error = originalError;
  }
  assert.equal(response.statusCode, 500);
  assert.equal(response.payload.message, 'Internal server error.');
});

test('normalizes and validates Indian mobile numbers', () => {
  assert.equal(normalizeMobile('+91 98765-43210'), '919876543210');
  assert.equal(isValidMobile('9876543210'), true);
  assert.equal(isValidMobile('1234567890'), false);
});

test('accepts real ISO dates and rejects invalid calendar dates', () => {
  assert.equal(isIsoDate('2026-12-01'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('01/12/2026'), false);
});

test('validates the mobile app transaction shape', () => {
  assert.deepEqual(
    validateTransaction({
      title: 'Market',
      category: 'Food',
      amount: '250.50',
      type: 'expense',
      date: '2026-12-01',
    }),
    {
      title: 'Market',
      category: 'Food',
      amount: 250.5,
      type: 'expense',
      date: '2026-12-01',
    },
  );
});

test('accepts a stable client ID for retry-safe transaction imports', () => {
  const transaction = validateTransaction({
    title: 'Market',
    category: 'Food',
    amount: 250,
    type: 'expense',
    date: '2026-12-01',
    clientId: 'legacy-transaction-1',
  });
  assert.equal(transaction.clientId, 'legacy-transaction-1');
  assert.throws(
    () => validateTransaction({
      title: 'Market',
      category: 'Food',
      amount: 250,
      type: 'expense',
      date: '2026-12-01',
      clientId: 'x'.repeat(65),
    }),
    /clientId must be between 1 and 64 characters/,
  );
});

test('rejects invalid transaction values and unrecognized fields', () => {
  assert.throws(
    () => validateTransaction({
      title: 'Market',
      category: 'Food',
      amount: -1,
      type: 'expense',
      date: '2026-12-01',
    }),
    /positive number/,
  );
  assert.throws(
    () => validateTransaction({
      title: 'Market',
      category: 'Food',
      amount: 10,
      type: 'expense',
      date: '2026-12-01',
      userId: 99,
    }),
    /Unexpected field/,
  );
});

test('partial transaction updates require at least one valid field', () => {
  assert.throws(() => validateTransaction({}, { partial: true }), /at least one field/);
  assert.deepEqual(
    validateTransaction({ description: 'Lunch' }, { partial: true }),
    { description: 'Lunch' },
  );
});

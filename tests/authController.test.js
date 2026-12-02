const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const { sendOtp } = require('../src/controllers/authController');

const makeResponse = () => ({
  json(payload) {
    this.payload = payload;
    return this;
  },
});

test('production OTPs are sent through MSG91 and are not returned in the response', async (t) => {
  const originalExecute = db.execute;
  const originalFetch = global.fetch;
  const environment = {
    NODE_ENV: process.env.NODE_ENV,
    MSG91_AUTH_KEY: process.env.MSG91_AUTH_KEY,
    MSG91_FLOW_TEMPLATE_ID: process.env.MSG91_FLOW_TEMPLATE_ID,
  };
  const requests = [];

  process.env.NODE_ENV = 'production';
  process.env.MSG91_AUTH_KEY = 'test-auth-key';
  process.env.MSG91_FLOW_TEMPLATE_ID = 'test-flow-id';
  db.execute = async (sql) => {
    if (sql.includes('TIMESTAMPDIFF')) return [[], []];
    if (sql.startsWith('INSERT INTO otp_verifications')) return [{ affectedRows: 1 }, []];
    throw new Error(`Unexpected OTP query: ${sql}`);
  };
  global.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ type: 'success' }) };
  };

  t.after(() => {
    db.execute = originalExecute;
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const response = makeResponse();
  await sendOtp(
    { body: { mobile: '9876543210' } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.payload.success, true);
  assert.equal('otp' in response.payload, false);
  assert.equal(requests.length, 1);
});

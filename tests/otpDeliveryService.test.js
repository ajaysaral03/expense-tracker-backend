const test = require('node:test');
const assert = require('node:assert/strict');
const sendOtpSms = require('../src/services/otpDeliveryService');

test('sends the OTP to MSG91 using the configured flow template', async (t) => {
  const originalAuthKey = process.env.MSG91_AUTH_KEY;
  const originalTemplateId = process.env.MSG91_FLOW_TEMPLATE_ID;
  const originalFetch = global.fetch;
  let request;

  process.env.MSG91_AUTH_KEY = 'test-auth-key';
  process.env.MSG91_FLOW_TEMPLATE_ID = 'test-flow-id';
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ type: 'success' }) };
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalAuthKey === undefined) delete process.env.MSG91_AUTH_KEY;
    else process.env.MSG91_AUTH_KEY = originalAuthKey;
    if (originalTemplateId === undefined) delete process.env.MSG91_FLOW_TEMPLATE_ID;
    else process.env.MSG91_FLOW_TEMPLATE_ID = originalTemplateId;
  });

  await sendOtpSms('9876543210', '4821');

  assert.equal(request.url, 'https://control.msg91.com/api/v5/flow');
  assert.equal(request.options.headers.authkey, 'test-auth-key');
  assert.deepEqual(JSON.parse(request.options.body), {
    template_id: 'test-flow-id',
    short_url: '0',
    recipients: [{ mobiles: '919876543210', VAR1: '4821' }],
  });
});

test('does not contact MSG91 when delivery settings are missing', async (t) => {
  const originalAuthKey = process.env.MSG91_AUTH_KEY;
  const originalTemplateId = process.env.MSG91_FLOW_TEMPLATE_ID;
  delete process.env.MSG91_AUTH_KEY;
  delete process.env.MSG91_FLOW_TEMPLATE_ID;
  t.after(() => {
    if (originalAuthKey === undefined) delete process.env.MSG91_AUTH_KEY;
    else process.env.MSG91_AUTH_KEY = originalAuthKey;
    if (originalTemplateId === undefined) delete process.env.MSG91_FLOW_TEMPLATE_ID;
    else process.env.MSG91_FLOW_TEMPLATE_ID = originalTemplateId;
  });

  await assert.rejects(
    sendOtpSms('9876543210', '4821'),
    { status: 503, message: /MSG91 auth key and flow template ID/ },
  );
});

test('surfaces provider rejection instead of reporting a successful send', async (t) => {
  const originalAuthKey = process.env.MSG91_AUTH_KEY;
  const originalTemplateId = process.env.MSG91_FLOW_TEMPLATE_ID;
  const originalFetch = global.fetch;
  process.env.MSG91_AUTH_KEY = 'test-auth-key';
  process.env.MSG91_FLOW_TEMPLATE_ID = 'test-flow-id';
  global.fetch = async () => ({
    ok: false,
    json: async () => ({ type: 'error' }),
  });
  t.after(() => {
    global.fetch = originalFetch;
    if (originalAuthKey === undefined) delete process.env.MSG91_AUTH_KEY;
    else process.env.MSG91_AUTH_KEY = originalAuthKey;
    if (originalTemplateId === undefined) delete process.env.MSG91_FLOW_TEMPLATE_ID;
    else process.env.MSG91_FLOW_TEMPLATE_ID = originalTemplateId;
  });

  await assert.rejects(
    sendOtpSms('9876543210', '4821'),
    { status: 502, message: /MSG91 did not accept the OTP message/ },
  );
});

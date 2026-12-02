const { HttpError } = require('../utils/errors');

const MSG91_FLOW_URL = 'https://control.msg91.com/api/v5/flow';

async function sendOtpSms(mobile, otp) {
  const authKey = process.env.MSG91_AUTH_KEY?.trim();
  const templateId = process.env.MSG91_FLOW_TEMPLATE_ID?.trim();
  if (!authKey || !templateId) {
    throw new HttpError(503, 'OTP delivery is not configured. Set the MSG91 auth key and flow template ID.');
  }

  let response;
  try {
    response = await fetch(MSG91_FLOW_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        authkey: authKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        template_id: templateId,
        short_url: '0',
        recipients: [{ mobiles: `91${mobile}`, VAR1: otp }],
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new HttpError(502, 'Could not reach the MSG91 SMS service.');
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new HttpError(502, 'MSG91 returned an invalid response.');
  }

  if (!response.ok || typeof result?.type !== 'string' || result.type.toLowerCase() !== 'success') {
    throw new HttpError(502, 'MSG91 did not accept the OTP message. Check the auth key and approved flow template.');
  }
}

module.exports = sendOtpSms;

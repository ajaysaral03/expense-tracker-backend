const test = require('node:test');
const assert = require('node:assert/strict');
const getDatabaseSslOptions = require('../src/config/databaseSsl');

test('Aiven TLS requires certificate verification and normalizes escaped newlines', (t) => {
  const originalSsl = process.env.DB_SSL;
  const originalCa = process.env.DB_SSL_CA;
  process.env.DB_SSL = 'true';
  process.env.DB_SSL_CA = '-----BEGIN CERTIFICATE-----\\nexample\\n-----END CERTIFICATE-----';
  t.after(() => {
    if (originalSsl === undefined) delete process.env.DB_SSL;
    else process.env.DB_SSL = originalSsl;
    if (originalCa === undefined) delete process.env.DB_SSL_CA;
    else process.env.DB_SSL_CA = originalCa;
  });

  assert.deepEqual(getDatabaseSslOptions(), {
    ca: '-----BEGIN CERTIFICATE-----\nexample\n-----END CERTIFICATE-----',
    rejectUnauthorized: true,
  });
});

test('database TLS stays disabled unless explicitly enabled', (t) => {
  const originalSsl = process.env.DB_SSL;
  delete process.env.DB_SSL;
  t.after(() => {
    if (originalSsl === undefined) delete process.env.DB_SSL;
    else process.env.DB_SSL = originalSsl;
  });

  assert.equal(getDatabaseSslOptions(), undefined);
});

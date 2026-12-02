const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const {
  createUser,
  setUserAccessStatus,
} = require('../src/controllers/adminManagementController');

function makeResponse() {
  return {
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
}

test('admin-created accounts start pending until a payment is approved', async (t) => {
  const originalExecute = db.execute;
  let insertedQuery = '';
  let insertedValues;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async (sql, values) => {
    insertedQuery = sql;
    insertedValues = values;
    return [{ insertId: 31 }, []];
  };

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
  await createUser(
    { body: { mobile: '9876543210', name: 'New user' } },
    response,
    (error) => { throw error; },
  );

  assert.match(insertedQuery, /access_status/);
  assert.deepEqual(insertedValues, ['9876543210', 'New user', 30000]);
  assert.equal(response.payload.user.accessStatus, 'pending');
});

test('admin can manually enable access for a user after verifying payment', async (t) => {
  const originalExecute = db.execute;
  let updatedQuery = '';
  let updatedValues;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async (sql, values) => {
    updatedQuery = sql;
    updatedValues = values;
    return [{ affectedRows: 1 }, []];
  };

  const response = makeResponse();
  await setUserAccessStatus(
    { params: { id: '31' } },
    response,
    (error) => { throw error; },
  );

  assert.match(updatedQuery, /SET access_status = \?/);
  assert.match(updatedQuery, /access_granted_at = CASE/);
  assert.match(updatedQuery, /COALESCE\(access_granted_at, NOW\(\)\)/);
  assert.deepEqual(updatedValues, ['active', 'active', 'active', 'active', 31]);
  assert.deepEqual(response.payload, {
    success: true,
    accessStatus: 'active',
    accessGranted: true,
  });
});

test('admin cannot grant access to a missing user', async (t) => {
  const originalExecute = db.execute;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async () => [{ affectedRows: 0 }, []];

  const response = makeResponse();
  let nextError;
  await setUserAccessStatus(
    { params: { id: '404' } },
    response,
    (error) => { nextError = error; },
  );

  assert.equal(nextError.status, 404);
});

test('admin can set access to pending and revoke an active trial', async (t) => {
  const originalExecute = db.execute;
  let updatedQuery = '';
  let updatedValues;
  t.after(() => { db.execute = originalExecute; });
  db.execute = async (sql, values) => {
    updatedQuery = sql;
    updatedValues = values;
    return [{ affectedRows: 1 }, []];
  };

  const response = makeResponse();
  await setUserAccessStatus(
    { params: { id: '31' }, body: { accessStatus: 'pending' } },
    response,
    (error) => { throw error; },
  );

  assert.match(updatedQuery, /trial_expires_at = CASE/);
  assert.deepEqual(updatedValues, ['pending', 'pending', 'pending', 'pending', 31]);
  assert.deepEqual(response.payload, {
    success: true,
    accessStatus: 'pending',
    accessGranted: false,
  });
});

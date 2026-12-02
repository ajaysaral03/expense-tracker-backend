const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const { updateTransaction } = require('../src/controllers/transactionController');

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

test('updates income and expense when a legacy edit request includes its matching ID', async (t) => {
  const originalExecute = db.execute;
  const calls = [];
  let updatedType = 'income';
  t.after(() => {
    db.execute = originalExecute;
  });
  db.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.startsWith('UPDATE transactions SET')) {
      return [{ affectedRows: 1 }, []];
    }
    return [[{
      id: 27,
      title: 'Updated entry',
      category: 'Work',
      amount: 1250,
      type: updatedType,
      transaction_date: '2026-12-02',
      description: 'Updated from the transaction list',
      image_uri: null,
    }], []];
  };

  for (const type of ['income', 'expense']) {
    updatedType = type;
    const response = makeResponse();
    const firstQuery = calls.length;
    await updateTransaction(
      {
        params: { id: '27' },
        user: { id: 5 },
        body: { id: '27', title: 'Updated entry', type, amount: 1250 },
      },
      response,
      (error) => {
        throw error;
      },
    );

    assert.equal(response.payload.transaction.type, type);
    assert.deepEqual(calls[firstQuery].values, ['Updated entry', 1250, type, '27', 5]);
  }
});

test('rejects a transaction body ID that does not match the URL ID', async (t) => {
  const originalExecute = db.execute;
  let queryCount = 0;
  t.after(() => {
    db.execute = originalExecute;
  });
  db.execute = async () => {
    queryCount += 1;
    return [[], []];
  };

  let responseError;
  await updateTransaction(
    {
      params: { id: '27' },
      user: { id: 5 },
      body: { id: '28', type: 'income' },
    },
    makeResponse(),
    (error) => {
      responseError = error;
    },
  );

  assert.equal(responseError.status, 400);
  assert.match(responseError.message, /must match the request URL/);
  assert.equal(queryCount, 0);
});

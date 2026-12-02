const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const { getUserActivity, listUsers } = require('../src/controllers/adminController');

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

test('lists each account with all-time and current-month totals', async (t) => {
  const originalExecute = db.execute;
  t.after(() => {
    db.execute = originalExecute;
  });
  db.execute = async (sql) => {
    if (sql.includes('SELECT COUNT(*) AS total FROM users')) {
      return [[{ total: 1 }], []];
    }
    return [[{
      id: 8,
      mobile: '9876543210',
      name: 'Test account',
      monthly_budget: 30000,
      created_at: '2026-01-01',
      has_photo: 1,
      transaction_count: 4,
      total_income: 1200,
      total_expenses: 350,
      monthly_income: 500,
      monthly_expenses: 100,
    }], []];
  };

  const response = makeResponse();
  await listUsers({ query: { limit: '10', offset: '0' } }, response, (error) => {
    throw error;
  });

  assert.equal(response.payload.users[0].totalIncome, 1200);
  assert.equal(response.payload.users[0].totalExpenses, 350);
  assert.equal(response.payload.users[0].monthlyIncome, 500);
  assert.equal(response.payload.users[0].monthlyExpenses, 100);
});

test('returns account totals, month breakdown, finance records and filtered transactions', async (t) => {
  const originalExecute = db.execute;
  const calls = [];
  t.after(() => {
    db.execute = originalExecute;
  });
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  db.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM users WHERE id = ?')) {
      return [[{ id: 8, mobile: '9876543210', name: 'Test account', monthly_budget: 30000, has_photo: 1, created_at: '2026-01-01 10:00:00' }], []];
    }
    if (sql.includes('AS transaction_count') && sql.includes('GROUP BY DATE_FORMAT')) {
      return [[{ month: currentMonth, transaction_count: 2, income: 500, expenses: 125 }], []];
    }
    if (sql.includes('AS has_receipt')) {
      return [[{ id: 13, title: 'Salary', category: 'Work', amount: 500, type: 'income', date: '2026-01-15', description: 'Monthly pay', has_receipt: 1 }], []];
    }
    if (sql.includes('SELECT COUNT(*) AS total FROM transactions')) {
      return [[{ total: 1 }], []];
    }
    if (sql.includes('SELECT COUNT(*) AS transaction_count')) {
      return [[{ transaction_count: 9, income: 1800, expenses: 700 }], []];
    }
    if (sql.includes('(SELECT COUNT(*) FROM category_budgets')) {
      return [[{ category_budgets: 1, savings_goals: 1, finance_accounts: 1, bills: 1, budget_alerts: 1, bill_alerts: 0 }], []];
    }
    if (sql.includes('FROM transactions WHERE user_id = ? AND type =')) {
      return [[{ category: 'Food', amount: 300 }], []];
    }
    if (sql.includes('FROM category_budgets')) {
      return [[{ id: 'budget-1', category: 'Food', amount: 500, has_image: 0 }], []];
    }
    if (sql.includes('FROM savings_goals')) {
      return [[{ id: 'goal-1', title: 'Trip', target: 1000, saved: 250, has_image: 0 }], []];
    }
    if (sql.includes('FROM finance_accounts')) {
      return [[{ id: 'account-1', name: 'Cash', type: 'Cash', balance: 350, owner_name: 'Test account', has_image: 0 }], []];
    }
    if (sql.includes('FROM bills')) {
      return [[{ id: 'bill-1', title: 'Internet', amount: 100, due_date: '2026-01-20', paid: 0, has_image: 0 }], []];
    }
    throw new Error(`Unexpected admin query: ${sql}`);
  };

  const response = makeResponse();
  await getUserActivity(
    { params: { id: '8' }, query: { limit: '10', offset: '0', month: '2026-01' } },
    response,
    (error) => {
      throw error;
    },
  );

  const activity = response.payload.activity;
  assert.equal(activity.summary.income, 1800);
  assert.equal(activity.summary.expenses, 700);
  assert.equal(activity.summary.net, 1100);
  assert.equal(activity.summary.currentMonth.income, 500);
  assert.equal(activity.summary.currentMonth.expenses, 125);
  assert.equal(activity.summary.currentMonth.net, 375);
  assert.equal(activity.transactionPage.month, '2026-01');
  assert.equal(activity.transactionPage.total, 1);
  assert.equal(activity.recentTransactions[0].description, 'Monthly pay');
  assert.equal(activity.financeRecords.categoryBudgets[0].category, 'Food');
  assert.equal(activity.financeRecords.savingsGoals[0].saved, 250);
  assert.equal(activity.financeRecords.accounts[0].balance, 350);
  assert.equal(activity.financeRecords.bills[0].paid, false);

  const transactionQuery = calls.find(({ sql }) => sql.includes('AS has_receipt'));
  assert.match(transactionQuery.sql, /transaction_date >= \? AND transaction_date < DATE_ADD/);
  assert.deepEqual(transactionQuery.values, [8, '2026-01-01', '2026-01-01', 10, 0]);
});

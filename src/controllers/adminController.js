const db = require('../config/database');
const { HttpError } = require('../utils/errors');

const tableDefinitions = [
  { name: 'users', purpose: 'App accounts, profile details and monthly budgets' },
  { name: 'otp_verifications', purpose: 'Temporary OTP activity; mobile is masked and the OTP hash is hidden' },
  { name: 'transactions', purpose: 'Income and expense records from all users' },
  { name: 'category_budgets', purpose: 'Per-user spending limits by category' },
  { name: 'savings_goals', purpose: 'Savings targets and saved progress' },
  { name: 'finance_accounts', purpose: 'Cash, bank and other finance accounts' },
  { name: 'bills', purpose: 'Bill amounts, due dates and payment status' },
  { name: 'notification_preferences', purpose: 'Per-user budget and bill alert settings' },
  { name: 'subscription_payment_requests', purpose: 'UPI and Google Play payment requests awaiting admin review' },
];

const tableBrowseDefinitions = {
  users: {
    columns: [
      { key: 'id', label: 'User ID' },
      { key: 'mobile', label: 'Mobile' },
      { key: 'name', label: 'Name' },
      { key: 'accessStatus', label: 'App access' },
      { key: 'monthlyBudget', label: 'Monthly budget' },
      { key: 'hasPhoto', label: 'Profile photo', kind: 'boolean' },
      { key: 'createdAt', label: 'Created' },
      { key: 'updatedAt', label: 'Profile updated' },
    ],
    select: "id, mobile, name, access_status AS accessStatus, monthly_budget AS monthlyBudget, IF(photo_uri IS NULL OR photo_uri = '', 0, 1) AS hasPhoto, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS createdAt, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updatedAt",
    searchColumns: ['mobile', 'name'],
    orderBy: 'id DESC',
  },
  otp_verifications: {
    columns: [
      { key: 'mobile', label: 'Mobile (masked)' },
      { key: 'attempts', label: 'Failed attempts' },
      { key: 'expiresAt', label: 'Expires at' },
      { key: 'lastSentAt', label: 'Last sent' },
    ],
    select: "CONCAT(LEFT(mobile, 3), '*****', RIGHT(mobile, 2)) AS mobile, attempts, DATE_FORMAT(expires_at, '%Y-%m-%d %H:%i:%s') AS expiresAt, DATE_FORMAT(last_sent_at, '%Y-%m-%d %H:%i:%s') AS lastSentAt",
    searchColumns: ['mobile'],
    orderBy: 'last_sent_at DESC',
  },
  transactions: {
    columns: [
      { key: 'id', label: 'Transaction ID' },
      { key: 'userId', label: 'User ID' },
      { key: 'title', label: 'Title' },
      { key: 'category', label: 'Category' },
      { key: 'amount', label: 'Amount' },
      { key: 'type', label: 'Type' },
      { key: 'date', label: 'Date' },
      { key: 'description', label: 'Description' },
      { key: 'clientId', label: 'App record ID' },
      { key: 'hasReceipt', label: 'Receipt image', kind: 'boolean' },
    ],
    select: "id, user_id AS userId, title, category, amount, type, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS date, description, client_id AS clientId, IF(image_uri IS NULL OR image_uri = '', 0, 1) AS hasReceipt",
    searchColumns: ['title', 'category', 'description'],
    orderBy: 'transaction_date DESC, id DESC',
  },
  category_budgets: {
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'id', label: 'Record ID' },
      { key: 'category', label: 'Category' },
      { key: 'amount', label: 'Budget amount' },
      { key: 'hasImage', label: 'Image attached', kind: 'boolean' },
    ],
    select: "user_id AS userId, id, category, amount, IF(image_uri IS NULL OR image_uri = '', 0, 1) AS hasImage",
    searchColumns: ['category'],
    orderBy: 'user_id, category',
  },
  savings_goals: {
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'id', label: 'Goal ID' },
      { key: 'title', label: 'Goal' },
      { key: 'target', label: 'Target' },
      { key: 'saved', label: 'Saved' },
      { key: 'hasImage', label: 'Image attached', kind: 'boolean' },
    ],
    select: "user_id AS userId, id, title, target, saved, IF(image_uri IS NULL OR image_uri = '', 0, 1) AS hasImage",
    searchColumns: ['title'],
    orderBy: 'user_id, title',
  },
  finance_accounts: {
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'id', label: 'Account ID' },
      { key: 'name', label: 'Account' },
      { key: 'type', label: 'Type' },
      { key: 'balance', label: 'Balance' },
      { key: 'ownerName', label: 'Owner' },
      { key: 'hasImage', label: 'Image attached', kind: 'boolean' },
    ],
    select: "user_id AS userId, id, name, type, balance, owner_name AS ownerName, IF(image_uri IS NULL OR image_uri = '', 0, 1) AS hasImage",
    searchColumns: ['name', 'type', 'owner_name'],
    orderBy: 'user_id, name',
  },
  bills: {
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'id', label: 'Bill ID' },
      { key: 'title', label: 'Bill' },
      { key: 'amount', label: 'Amount' },
      { key: 'dueDate', label: 'Due date' },
      { key: 'paid', label: 'Paid', kind: 'boolean' },
      { key: 'hasImage', label: 'Image attached', kind: 'boolean' },
    ],
    select: "user_id AS userId, id, title, amount, DATE_FORMAT(due_date, '%Y-%m-%d') AS dueDate, paid, IF(image_uri IS NULL OR image_uri = '', 0, 1) AS hasImage",
    searchColumns: ['title'],
    orderBy: 'due_date, user_id',
  },
  notification_preferences: {
    columns: [
      { key: 'userId', label: 'User ID' },
      { key: 'budgetAlerts', label: 'Budget alerts', kind: 'boolean' },
      { key: 'billAlerts', label: 'Bill alerts', kind: 'boolean' },
    ],
    select: 'user_id AS userId, budget_alerts AS budgetAlerts, bill_alerts AS billAlerts',
    searchColumns: [],
    orderBy: 'user_id',
  },
  subscription_payment_requests: {
    columns: [
      { key: 'id', label: 'Request ID' },
      { key: 'userId', label: 'User ID' },
      { key: 'paymentMethod', label: 'Payment method' },
      { key: 'productId', label: 'Product' },
      { key: 'amount', label: 'Amount' },
      { key: 'paymentReference', label: 'UPI UTR / Play order ID' },
      { key: 'verificationStatus', label: 'Verification' },
      { key: 'status', label: 'Review status' },
      { key: 'createdAt', label: 'Requested at' },
      { key: 'reviewedAt', label: 'Reviewed at' },
      { key: 'reviewedBy', label: 'Reviewed by' },
    ],
    select: "id, user_id AS userId, payment_method AS paymentMethod, product_id AS productId, amount, payment_reference AS paymentReference, verification_status AS verificationStatus, status, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS createdAt, DATE_FORMAT(reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewedAt, reviewed_by_mobile AS reviewedBy",
    searchColumns: ['payment_reference'],
    orderBy: 'created_at DESC, id DESC',
  },
};

const getMonthDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const getMonthStart = (month) => `${month}-01`;

const parsePagination = (query) => {
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 25, 1), 100);
  const offset = Math.max(Number.parseInt(query.offset, 10) || 0, 0);
  return { limit, offset };
};

async function getOverview(req, res, next) {
  try {
    const now = new Date();
    const currentMonth = getMonthDate(now);
    const currentStart = getMonthStart(currentMonth);
    const firstChartMonth = getMonthDate(new Date(now.getFullYear(), now.getMonth() - 5, 1));
    const chartStart = getMonthStart(firstChartMonth);
    const chartEnd = getMonthStart(getMonthDate(new Date(now.getFullYear(), now.getMonth() + 1, 1)));

    const [userRows, transactionRows, summaryRows, activeRows, recentRows, monthlyRows] = await Promise.all([
      db.execute('SELECT COUNT(*) AS total FROM users'),
      db.execute('SELECT COUNT(*) AS total FROM transactions'),
      db.execute(
        `SELECT type, COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE transaction_date >= ? AND transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)
         GROUP BY type`,
        [currentStart, currentStart],
      ),
      db.execute('SELECT COUNT(*) AS total FROM users WHERE updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)'),
      db.execute(
        `SELECT t.id, t.title, t.category, t.amount, t.type,
                DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS date,
                u.name AS userName, u.mobile AS userMobile
         FROM transactions t JOIN users u ON u.id = t.user_id
         ORDER BY t.transaction_date DESC, t.id DESC LIMIT 8`,
      ),
      db.execute(
        `SELECT DATE_FORMAT(transaction_date, '%Y-%m') AS month, type, SUM(amount) AS total
         FROM transactions
         WHERE transaction_date >= ? AND transaction_date < ?
         GROUP BY month, type ORDER BY month`,
        [chartStart, chartEnd],
      ),
    ]);

    const totals = summaryRows[0];
    const income = Number(totals.find((row) => row.type === 'income')?.total || 0);
    const expenses = Number(totals.find((row) => row.type === 'expense')?.total || 0);
    const monthly = [];
    for (let index = 5; index >= 0; index -= 1) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - index, 1);
      const key = getMonthDate(monthDate);
      const monthRows = monthlyRows[0].filter((row) => row.month === key);
      monthly.push({
        month: key,
        label: monthDate.toLocaleDateString('en-IN', { month: 'short' }),
        income: Number(monthRows.find((row) => row.type === 'income')?.total || 0),
        expenses: Number(monthRows.find((row) => row.type === 'expense')?.total || 0),
      });
    }

    return res.json({
      success: true,
      overview: {
        users: Number(userRows[0][0].total),
        transactions: Number(transactionRows[0][0].total),
        activeUsers: Number(activeRows[0][0].total),
        income,
        expenses,
        net: income - expenses,
        month: currentMonth,
        monthly,
        recentTransactions: recentRows[0].map((row) => ({
          id: String(row.id),
          title: row.title,
          category: row.category,
          amount: Number(row.amount),
          type: row.type,
          date: row.date,
          userName: row.userName,
          userMobile: row.userMobile,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function listUsers(req, res, next) {
  try {
    const { limit, offset } = parsePagination(req.query);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const where = search ? 'WHERE u.mobile LIKE ? OR u.name LIKE ?' : '';
    const filterValues = search ? [`%${search}%`, `%${search}%`] : [];
    const now = new Date();
    const currentMonthStart = getMonthStart(getMonthDate(now));
    const nextMonthStart = getMonthStart(
      getMonthDate(new Date(now.getFullYear(), now.getMonth() + 1, 1)),
    );
    const [countRows, userRows] = await Promise.all([
      db.execute(`SELECT COUNT(*) AS total FROM users u ${where}`, filterValues),
      db.execute(
        `SELECT u.id, u.mobile, u.name, u.access_status, u.monthly_budget, u.created_at,
                DATE_FORMAT(u.trial_expires_at, '%Y-%m-%d %H:%i:%s') AS trial_expires_at,
                u.trial_expires_at > NOW() AS trial_active,
                IF(u.photo_uri IS NULL OR u.photo_uri = '', 0, 1) AS has_photo,
                COALESCE(t.transaction_count, 0) AS transaction_count,
                COALESCE(t.total_income, 0) AS total_income,
                COALESCE(t.total_expenses, 0) AS total_expenses,
                COALESCE(t.monthly_income, 0) AS monthly_income,
                COALESCE(t.monthly_expenses, 0) AS monthly_expenses
         FROM users u
         LEFT JOIN (
           SELECT user_id, COUNT(*) AS transaction_count,
                  SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS total_income,
                  SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) AS total_expenses,
                  SUM(CASE WHEN type = 'income' AND transaction_date >= ? AND transaction_date < ? THEN amount ELSE 0 END) AS monthly_income,
                  SUM(CASE WHEN type = 'expense' AND transaction_date >= ? AND transaction_date < ? THEN amount ELSE 0 END) AS monthly_expenses
           FROM transactions GROUP BY user_id
         ) t ON t.user_id = u.id
         ${where}
         ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
        [
          currentMonthStart,
          nextMonthStart,
          currentMonthStart,
          nextMonthStart,
          ...filterValues,
          limit,
          offset,
        ],
      ),
    ]);

    return res.json({
      success: true,
      total: Number(countRows[0][0].total),
      limit,
      offset,
      users: userRows[0].map((row) => ({
        id: Number(row.id),
        mobile: row.mobile,
        name: row.name,
        accessStatus: row.access_status || 'active',
        trialActive: Number(row.trial_active) === 1,
        trialExpiresAt: row.trial_expires_at,
        monthlyBudget: Number(row.monthly_budget),
        createdAt: row.created_at,
        hasPhoto: Boolean(row.has_photo),
        transactionCount: Number(row.transaction_count),
        totalIncome: Number(row.total_income),
        totalExpenses: Number(row.total_expenses),
        monthlyIncome: Number(row.monthly_income),
        monthlyExpenses: Number(row.monthly_expenses),
      })),
    });
  } catch (error) {
    return next(error);
  }
}

async function getUserActivity(req, res, next) {
  try {
    const userId = Number(req.params.id);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new HttpError(400, 'User ID must be a positive integer.');
    }
    const { limit, offset } = parsePagination(req.query);
    const month = req.query.month === undefined ? 'all' : req.query.month;
    if (typeof month !== 'string' || (month !== 'all' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
      throw new HttpError(400, 'Month must use YYYY-MM format or be all.');
    }

    const currentMonth = getMonthDate(new Date());
    const transactionConditions = ['user_id = ?'];
    const transactionValues = [userId];
    if (month !== 'all') {
      const monthStart = getMonthStart(month);
      transactionConditions.push('transaction_date >= ? AND transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)');
      transactionValues.push(monthStart, monthStart);
    }
    const transactionWhere = transactionConditions.join(' AND ');

    const [
      userRows,
      summaryRows,
      financeRows,
      transactionRows,
      transactionCountRows,
      monthlyRows,
      categoryRows,
      categoryBudgetRows,
      goalRows,
      accountRows,
      billRows,
    ] = await Promise.all([
      db.execute(
        `SELECT id, mobile, name, access_status, monthly_budget,
                IF(photo_uri IS NULL OR photo_uri = '', 0, 1) AS has_photo,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM users WHERE id = ?`,
        [userId],
      ),
      db.execute(
        `SELECT COUNT(*) AS transaction_count,
                COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
                COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses
         FROM transactions WHERE user_id = ?`,
        [userId],
      ),
      db.execute(
        `SELECT
           (SELECT COUNT(*) FROM category_budgets WHERE user_id = ?) AS category_budgets,
           (SELECT COUNT(*) FROM savings_goals WHERE user_id = ?) AS savings_goals,
           (SELECT COUNT(*) FROM finance_accounts WHERE user_id = ?) AS finance_accounts,
           (SELECT COUNT(*) FROM bills WHERE user_id = ?) AS bills,
           COALESCE((SELECT budget_alerts FROM notification_preferences WHERE user_id = ?), 1) AS budget_alerts,
           COALESCE((SELECT bill_alerts FROM notification_preferences WHERE user_id = ?), 1) AS bill_alerts`,
        [userId, userId, userId, userId, userId, userId],
      ),
      db.execute(
        `SELECT id, title, category, amount, type,
                  DATE_FORMAT(transaction_date, '%Y-%m-%d') AS date, description,
                  IF(image_uri IS NULL OR image_uri = '', 0, 1) AS has_receipt
           FROM transactions WHERE ${transactionWhere}
           ORDER BY transaction_date DESC, id DESC LIMIT ? OFFSET ?`,
        [...transactionValues, limit, offset],
      ),
      db.execute(
        `SELECT COUNT(*) AS total FROM transactions WHERE ${transactionWhere}`,
        transactionValues,
      ),
      db.execute(
        `SELECT DATE_FORMAT(transaction_date, '%Y-%m') AS month, COUNT(*) AS transaction_count,
                  COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
                  COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses
           FROM transactions WHERE user_id = ?
           GROUP BY DATE_FORMAT(transaction_date, '%Y-%m') ORDER BY month`,
        [userId],
      ),
      db.execute(
        `SELECT category, COALESCE(SUM(amount), 0) AS amount
         FROM transactions WHERE user_id = ? AND type = 'expense'
         GROUP BY category ORDER BY amount DESC LIMIT 5`,
        [userId],
      ),
      db.execute(
        `SELECT id, category, amount,
                  IF(image_uri IS NULL OR image_uri = '', 0, 1) AS has_image
           FROM category_budgets WHERE user_id = ? ORDER BY category`,
        [userId],
      ),
      db.execute(
        `SELECT id, title, target, saved,
                  IF(image_uri IS NULL OR image_uri = '', 0, 1) AS has_image
           FROM savings_goals WHERE user_id = ? ORDER BY title`,
        [userId],
      ),
      db.execute(
        `SELECT id, name, type, balance, owner_name,
                  IF(image_uri IS NULL OR image_uri = '', 0, 1) AS has_image
           FROM finance_accounts WHERE user_id = ? ORDER BY name`,
        [userId],
      ),
      db.execute(
        `SELECT id, title, amount, DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date, paid,
                  IF(image_uri IS NULL OR image_uri = '', 0, 1) AS has_image
           FROM bills WHERE user_id = ? ORDER BY due_date`,
        [userId],
      ),
    ]);

    if (!userRows[0].length) {
      throw new HttpError(404, 'User not found.');
    }
    const user = userRows[0][0];
    const summary = summaryRows[0][0];
    const finance = financeRows[0][0];
    const monthlyTotals = monthlyRows[0].map((row) => ({
      month: row.month,
      transactionCount: Number(row.transaction_count),
      income: Number(row.income),
      expenses: Number(row.expenses),
      net: Number(row.income) - Number(row.expenses),
    }));
    const currentMonthTotals = monthlyTotals.find((row) => row.month === currentMonth) || {
      month: currentMonth,
      transactionCount: 0,
      income: 0,
      expenses: 0,
      net: 0,
    };
    return res.json({
      success: true,
      activity: {
        user: {
          id: Number(user.id),
          mobile: user.mobile,
          name: user.name,
          accessStatus: user.access_status || 'active',
          monthlyBudget: Number(user.monthly_budget),
          hasPhoto: Boolean(user.has_photo),
          createdAt: user.created_at,
        },
        summary: {
          transactionCount: Number(summary.transaction_count),
          income: Number(summary.income),
          expenses: Number(summary.expenses),
          net: Number(summary.income) - Number(summary.expenses),
          currentMonth: currentMonthTotals,
        },
        monthlyTotals,
        transactionPage: { limit, offset, total: Number(transactionCountRows[0][0].total), month },
        finance: {
          categoryBudgets: Number(finance.category_budgets),
          savingsGoals: Number(finance.savings_goals),
          accounts: Number(finance.finance_accounts),
          bills: Number(finance.bills),
          budgetAlerts: Boolean(finance.budget_alerts),
          billAlerts: Boolean(finance.bill_alerts),
        },
        financeRecords: {
          categoryBudgets: categoryBudgetRows[0].map((row) => ({
            id: row.id,
            category: row.category,
            amount: Number(row.amount),
            hasImage: Boolean(row.has_image),
          })),
          savingsGoals: goalRows[0].map((row) => ({
            id: row.id,
            title: row.title,
            target: Number(row.target),
            saved: Number(row.saved),
            hasImage: Boolean(row.has_image),
          })),
          accounts: accountRows[0].map((row) => ({
            id: row.id,
            name: row.name,
            type: row.type,
            balance: Number(row.balance),
            ownerName: row.owner_name,
            hasImage: Boolean(row.has_image),
          })),
          bills: billRows[0].map((row) => ({
            id: row.id,
            title: row.title,
            amount: Number(row.amount),
            dueDate: row.due_date,
            paid: Boolean(row.paid),
            hasImage: Boolean(row.has_image),
          })),
        },
        recentTransactions: transactionRows[0].map((row) => ({
          id: String(row.id),
          title: row.title,
          category: row.category,
          amount: Number(row.amount),
          type: row.type,
          date: row.date,
          description: row.description,
          hasReceipt: Boolean(row.has_receipt),
        })),
        topExpenseCategories: categoryRows[0].map((row) => ({
          category: row.category,
          amount: Number(row.amount),
        })),
        locationTracking: false,
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function listTransactions(req, res, next) {
  try {
    const { limit, offset } = parsePagination(req.query);
    const conditions = [];
    const values = [];
    const { month, type, search } = req.query;

    if (month !== undefined) {
      if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new HttpError(400, 'Month must use YYYY-MM format.');
      }
      const start = getMonthStart(month);
      conditions.push('t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)');
      values.push(start, start);
    }
    if (type !== undefined) {
      if (!['income', 'expense'].includes(type)) {
        throw new HttpError(400, 'Type must be income or expense.');
      }
      conditions.push('t.type = ?');
      values.push(type);
    }
    if (typeof search === 'string' && search.trim()) {
      const term = `%${search.trim().slice(0, 100)}%`;
      conditions.push('(t.title LIKE ? OR t.category LIKE ? OR u.name LIKE ? OR u.mobile LIKE ?)');
      values.push(term, term, term, term);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [countRows, transactionRows] = await Promise.all([
      db.execute(
        `SELECT COUNT(*) AS total FROM transactions t JOIN users u ON u.id = t.user_id ${where}`,
        values,
      ),
      db.execute(
        `SELECT t.id, t.title, t.category, t.amount, t.type,
                DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS date,
                t.description, u.id AS userId, u.name AS userName, u.mobile AS userMobile
         FROM transactions t JOIN users u ON u.id = t.user_id ${where}
         ORDER BY t.transaction_date DESC, t.id DESC LIMIT ? OFFSET ?`,
        [...values, limit, offset],
      ),
    ]);

    return res.json({
      success: true,
      total: Number(countRows[0][0].total),
      limit,
      offset,
      transactions: transactionRows[0].map((row) => ({
        id: String(row.id),
        title: row.title,
        category: row.category,
        amount: Number(row.amount),
        type: row.type,
        date: row.date,
        description: row.description,
        userId: Number(row.userId),
        userName: row.userName,
        userMobile: row.userMobile,
      })),
    });
  } catch (error) {
    return next(error);
  }
}

async function listTables(req, res, next) {
  try {
    const tables = await Promise.all(
      tableDefinitions.map(async ({ name, purpose }) => {
        const [rows] = await db.execute(`SELECT COUNT(*) AS total FROM \`${name}\``);
        return {
          name,
          purpose,
          records: Number(rows[0].total),
          canBrowse: Boolean(tableBrowseDefinitions[name]),
          ...(tableBrowseDefinitions[name]
            ? {}
            : { protectedReason: 'OTP hashes and temporary login data are not displayed.' }),
        };
      }),
    );
    return res.json({
      success: true,
      database: process.env.DB_NAME || 'expense_tracker',
      tables,
    });
  } catch (error) {
    return next(error);
  }
}

async function listTableRows(req, res, next) {
  try {
    const tableName = req.params.tableName;
    if (!Object.prototype.hasOwnProperty.call(tableBrowseDefinitions, tableName)) {
      throw new HttpError(404, 'This table is unavailable for browsing.');
    }
    const definition = tableBrowseDefinitions[tableName];

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 25, 1), 100);
    const offset = Math.min(Math.max(Number.parseInt(req.query.offset, 10) || 0, 0), 1000000000);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search.length > 100) {
      throw new HttpError(400, 'Search must be 100 characters or fewer.');
    }

    const where = [];
    const values = [];
    if (search && definition.searchColumns.length) {
      where.push(`(${definition.searchColumns.map((column) => `\`${column}\` LIKE ?`).join(' OR ')})`);
      values.push(...definition.searchColumns.map(() => `%${search}%`));
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await db.execute(
      `SELECT COUNT(*) AS total FROM \`${tableName}\` ${whereSql}`,
      values,
    );
    const [rows] = await db.execute(
      `SELECT ${definition.select} FROM \`${tableName}\` ${whereSql}
       ORDER BY ${definition.orderBy} LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );

    return res.json({
      success: true,
      table: tableName,
      columns: definition.columns,
      rows,
      total: Number(countRows[0].total),
      limit,
      offset,
      search,
      searchable: definition.searchColumns.length > 0,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getOverview,
  listUsers,
  getUserActivity,
  listTransactions,
  listTables,
  listTableRows,
};

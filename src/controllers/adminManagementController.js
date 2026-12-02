const db = require('../config/database');
const { HttpError } = require('../utils/errors');
const {
  cleanString,
  isValidMobile,
  normalizeMobile,
  parseMoney,
  validateTransaction,
} = require('../utils/validation');
const { moduleSpecs, parseModuleArray } = require('./financeController');

const financeSpecs = new Map(moduleSpecs.map((spec) => [spec.key, spec]));

function parseId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new HttpError(400, `${label} must be a positive integer.`);
  }
  return id;
}

function requireObject(body, message) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, message);
  }
  return body;
}

async function ensureUserExists(userId) {
  const [rows] = await db.execute('SELECT id FROM users WHERE id = ?', [userId]);
  if (!rows.length) {
    throw new HttpError(404, 'User not found.');
  }
}

async function createUser(req, res, next) {
  try {
    const body = requireObject(req.body, 'A user object is required.');
    const allowed = new Set(['mobile', 'name', 'monthlyBudget']);
    const unexpected = Object.keys(body).filter((key) => !allowed.has(key));
    if (unexpected.length) {
      throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
    }

    const mobile = normalizeMobile(body.mobile);
    if (!isValidMobile(mobile)) {
      throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number.');
    }
    const name = cleanString(body.name);
    if (name.length > 100) {
      throw new HttpError(400, 'Name must be 100 characters or fewer.');
    }
    const monthlyBudget = body.monthlyBudget === undefined ? 30000 : parseMoney(body.monthlyBudget);
    if (monthlyBudget === null || monthlyBudget <= 0 || monthlyBudget > 9999999999) {
      throw new HttpError(400, 'Monthly budget must be a positive number.');
    }

    try {
      const [result] = await db.execute(
        `INSERT INTO users (mobile, name, monthly_budget, access_status)
         VALUES (?, ?, ?, 'pending')`,
        [mobile, name, monthlyBudget],
      );
      return res.status(201).json({
        success: true,
        user: {
          id: Number(result.insertId),
          mobile,
          name,
          monthlyBudget,
          accessStatus: 'pending',
          transactionCount: 0,
        },
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw new HttpError(409, 'An account already exists for this mobile number.');
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  }
}

async function updateUser(req, res, next) {
  try {
    const userId = parseId(req.params.id, 'User ID');
    const body = requireObject(req.body, 'A user update object is required.');
    const allowed = new Set(['name', 'monthlyBudget']);
    const unexpected = Object.keys(body).filter((key) => !allowed.has(key));
    if (unexpected.length) {
      throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
    }
    const updates = [];
    const values = [];
    if (body.name !== undefined) {
      const name = cleanString(body.name);
      if (name.length > 100) {
        throw new HttpError(400, 'Name must be 100 characters or fewer.');
      }
      updates.push('name = ?');
      values.push(name);
    }
    if (body.monthlyBudget !== undefined) {
      const monthlyBudget = parseMoney(body.monthlyBudget);
      if (monthlyBudget === null || monthlyBudget <= 0 || monthlyBudget > 9999999999) {
        throw new HttpError(400, 'Monthly budget must be a positive number.');
      }
      updates.push('monthly_budget = ?');
      values.push(monthlyBudget);
    }
    if (!updates.length) {
      throw new HttpError(400, 'Provide a name or monthly budget to update.');
    }

    values.push(userId);
    const [result] = await db.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    if (!result.affectedRows) {
      await ensureUserExists(userId);
    }
    const [rows] = await db.execute(
      `SELECT u.id, u.mobile, u.name, u.monthly_budget, u.created_at,
              (SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id) AS transaction_count
       FROM users u WHERE u.id = ?`,
      [userId],
    );
    const row = rows[0];
    return res.json({
      success: true,
      user: {
        id: Number(row.id),
        mobile: row.mobile,
        name: row.name,
        monthlyBudget: Number(row.monthly_budget),
        createdAt: row.created_at,
        transactionCount: Number(row.transaction_count),
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function setUserAccessStatus(req, res, next) {
  try {
    const userId = parseId(req.params.id, 'User ID');
    const body = requireObject(req.body || {}, 'An access status is required.');
    const unexpected = Object.keys(body).filter((key) => key !== 'accessStatus');
    if (unexpected.length) {
      throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
    }
    const accessStatus = body.accessStatus === undefined ? 'active' : body.accessStatus;
    if (!['active', 'pending'].includes(accessStatus)) {
      throw new HttpError(400, 'Access status must be active or pending.');
    }
    const [result] = await db.execute(
      `UPDATE users
       SET access_status = ?,
           access_granted_at = CASE
             WHEN ? = 'active' THEN COALESCE(access_granted_at, NOW())
             ELSE access_granted_at
           END,
           trial_started_at = CASE
             WHEN ? = 'pending' THEN COALESCE(trial_started_at, NOW())
             ELSE trial_started_at
           END,
           trial_expires_at = CASE
             WHEN ? = 'pending' THEN NOW()
             ELSE trial_expires_at
           END
       WHERE id = ?`,
      [accessStatus, accessStatus, accessStatus, accessStatus, userId],
    );
    if (!result.affectedRows) {
      await ensureUserExists(userId);
    }
    return res.json({
      success: true,
      accessStatus,
      accessGranted: accessStatus === 'active',
    });
  } catch (error) {
    return next(error);
  }
}

async function deleteUser(req, res, next) {
  let connection;
  let transactionFinished = false;
  try {
    const userId = parseId(req.params.id, 'User ID');
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT id, mobile FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!rows.length) {
      throw new HttpError(404, 'User not found.');
    }
    if (normalizeMobile(rows[0].mobile) === normalizeMobile(process.env.ADMIN_MOBILE)) {
      throw new HttpError(409, 'The active admin account cannot be deleted.');
    }
    await connection.execute('DELETE FROM otp_verifications WHERE mobile = ?', [rows[0].mobile]);
    await connection.execute('DELETE FROM users WHERE id = ?', [userId]);
    await connection.commit();
    transactionFinished = true;
    return res.json({ success: true, message: 'User and their app data were deleted.' });
  } catch (error) {
    if (connection && !transactionFinished) {
      await connection.rollback();
    }
    return next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function createTransaction(req, res, next) {
  try {
    const body = requireObject(req.body, 'A transaction object is required.');
    const { userId: rawUserId, ...transactionBody } = body;
    const userId = parseId(rawUserId, 'User ID');
    const transaction = validateTransaction(transactionBody);
    await ensureUserExists(userId);
    const [result] = await db.execute(
      `INSERT INTO transactions
       (user_id, client_id, title, category, amount, type, transaction_date, description, image_uri)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        transaction.clientId ?? null,
        transaction.title,
        transaction.category,
        transaction.amount,
        transaction.type,
        transaction.date,
        transaction.description || '',
        transaction.imageUri ?? null,
      ],
    );
    const [rows] = await db.execute(
      `SELECT t.id, t.title, t.category, t.amount, t.type,
              DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS date,
              t.description, u.id AS userId, u.name AS userName, u.mobile AS userMobile
       FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.id = ?`,
      [result.insertId],
    );
    return res.status(201).json({ success: true, transaction: mapAdminTransaction(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

async function updateTransaction(req, res, next) {
  try {
    const transactionId = parseId(req.params.id, 'Transaction ID');
    const changes = validateTransaction(req.body, { partial: true });
    const columns = {
      title: 'title',
      category: 'category',
      amount: 'amount',
      type: 'type',
      date: 'transaction_date',
      description: 'description',
      imageUri: 'image_uri',
      clientId: 'client_id',
    };
    const updates = Object.entries(changes);
    const [result] = await db.execute(
      `UPDATE transactions SET ${updates.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`,
      [...updates.map(([, value]) => value), transactionId],
    );
    if (!result.affectedRows) {
      const [existing] = await db.execute('SELECT id FROM transactions WHERE id = ?', [transactionId]);
      if (!existing.length) {
        throw new HttpError(404, 'Transaction not found.');
      }
    }
    const [rows] = await db.execute(
      `SELECT t.id, t.title, t.category, t.amount, t.type,
              DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS date,
              t.description, u.id AS userId, u.name AS userName, u.mobile AS userMobile
       FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.id = ?`,
      [transactionId],
    );
    return res.json({ success: true, transaction: mapAdminTransaction(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

async function deleteTransaction(req, res, next) {
  try {
    const transactionId = parseId(req.params.id, 'Transaction ID');
    const [result] = await db.execute('DELETE FROM transactions WHERE id = ?', [transactionId]);
    if (!result.affectedRows) {
      throw new HttpError(404, 'Transaction not found.');
    }
    return res.json({ success: true, message: 'Transaction deleted.' });
  } catch (error) {
    return next(error);
  }
}

function mapAdminTransaction(row) {
  return {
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
  };
}

function getFinanceSpec(module) {
  const spec = financeSpecs.get(module);
  if (!spec) {
    throw new HttpError(404, 'Finance module not found.');
  }
  return spec;
}

function parseFinanceItem(body, spec) {
  const { userId: rawUserId, ...itemBody } = requireObject(body, 'A finance record is required.');
  return {
    userId: parseId(rawUserId, 'User ID'),
    item: parseModuleArray([itemBody], spec)[0],
  };
}

async function getFinanceRecord(spec, userId, id) {
  const [rows] = await db.execute(
    `SELECT record.*, users.name AS user_name, users.mobile AS user_mobile
     FROM \`${spec.table}\` AS record
     JOIN users ON users.id = record.user_id
     WHERE record.user_id = ? AND record.id = ?`,
    [userId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Finance record not found.');
  }
  return {
    ...spec.map(rows[0]),
    userId: Number(rows[0].user_id),
    userName: rows[0].user_name,
    userMobile: rows[0].user_mobile,
  };
}

async function listFinanceRecords(req, res, next) {
  try {
    const spec = getFinanceSpec(req.params.module);
    const userId = parseId(req.query.userId, 'User ID');
    await ensureUserExists(userId);
    const ordering = spec.key === 'bills' ? 'record.due_date, record.id' : 'record.id';
    const [rows] = await db.execute(
      `SELECT record.*, users.name AS user_name, users.mobile AS user_mobile
       FROM \`${spec.table}\` AS record
       JOIN users ON users.id = record.user_id
       WHERE record.user_id = ? ORDER BY ${ordering}`,
      [userId],
    );
    return res.json({
      success: true,
      module: spec.key,
      records: rows.map((row) => ({
        ...spec.map(row),
        userId: Number(row.user_id),
        userName: row.user_name,
        userMobile: row.user_mobile,
      })),
    });
  } catch (error) {
    return next(error);
  }
}

async function createFinanceRecord(req, res, next) {
  try {
    const spec = getFinanceSpec(req.params.module);
    const { userId, item } = parseFinanceItem(req.body, spec);
    await ensureUserExists(userId);
    const columns = [...spec.columns, 'user_id'];
    const values = [...spec.fields.map((field) => item[field] ?? null), userId];
    try {
      await db.execute(
        `INSERT INTO \`${spec.table}\` (${columns.join(', ')})
         VALUES (${columns.map(() => '?').join(', ')})`,
        values,
      );
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw new HttpError(409, 'A record with that ID already exists for this user.');
      }
      throw error;
    }
    return res.status(201).json({ success: true, record: await getFinanceRecord(spec, userId, item.id) });
  } catch (error) {
    return next(error);
  }
}

async function updateFinanceRecord(req, res, next) {
  try {
    const spec = getFinanceSpec(req.params.module);
    const userId = parseId(req.params.userId, 'User ID');
    const { userId: bodyUserId, item } = parseFinanceItem({ ...req.body, userId }, spec);
    const recordId = cleanString(req.params.id);
    if (item.id !== recordId) {
      throw new HttpError(400, 'The record ID cannot be changed.');
    }
    const updates = spec.columns.slice(1).map((column, index) => `${column} = ?`);
    const values = [
      ...spec.fields.slice(1).map((field) => item[field] ?? null),
      recordId,
      bodyUserId,
    ];
    const [result] = await db.execute(
      `UPDATE \`${spec.table}\` SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`,
      values,
    );
    if (!result.affectedRows) {
      await getFinanceRecord(spec, bodyUserId, recordId);
    }
    return res.json({ success: true, record: await getFinanceRecord(spec, bodyUserId, recordId) });
  } catch (error) {
    return next(error);
  }
}

async function deleteFinanceRecord(req, res, next) {
  try {
    const spec = getFinanceSpec(req.params.module);
    const userId = parseId(req.params.userId, 'User ID');
    const id = cleanString(req.params.id);
    if (!id || id.length > 64) {
      throw new HttpError(400, 'Finance record ID is invalid.');
    }
    const [result] = await db.execute(
      `DELETE FROM \`${spec.table}\` WHERE user_id = ? AND id = ?`,
      [userId, id],
    );
    if (!result.affectedRows) {
      throw new HttpError(404, 'Finance record not found.');
    }
    return res.json({ success: true, message: 'Finance record deleted.' });
  } catch (error) {
    return next(error);
  }
}

async function getNotificationPreferences(req, res, next) {
  try {
    const userId = parseId(req.params.userId, 'User ID');
    await ensureUserExists(userId);
    const [rows] = await db.execute(
      'SELECT budget_alerts, bill_alerts FROM notification_preferences WHERE user_id = ?',
      [userId],
    );
    return res.json({
      success: true,
      userId,
      notificationPreferences: rows.length
        ? { budgetAlerts: Boolean(rows[0].budget_alerts), billAlerts: Boolean(rows[0].bill_alerts) }
        : { budgetAlerts: true, billAlerts: true },
    });
  } catch (error) {
    return next(error);
  }
}

async function updateNotificationPreferences(req, res, next) {
  try {
    const userId = parseId(req.params.userId, 'User ID');
    const body = requireObject(req.body, 'Notification preferences are required.');
    if (
      typeof body.budgetAlerts !== 'boolean'
      || typeof body.billAlerts !== 'boolean'
      || Object.keys(body).some((key) => !['budgetAlerts', 'billAlerts'].includes(key))
    ) {
      throw new HttpError(400, 'Provide boolean budgetAlerts and billAlerts values.');
    }
    await ensureUserExists(userId);
    await db.execute(
      `INSERT INTO notification_preferences (user_id, budget_alerts, bill_alerts)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE budget_alerts = VALUES(budget_alerts), bill_alerts = VALUES(bill_alerts)`,
      [userId, body.budgetAlerts, body.billAlerts],
    );
    return res.json({ success: true, userId, notificationPreferences: body });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  createUser,
  updateUser,
  setUserAccessStatus,
  deleteUser,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  listFinanceRecords,
  createFinanceRecord,
  updateFinanceRecord,
  deleteFinanceRecord,
  getNotificationPreferences,
  updateNotificationPreferences,
};

const db = require('../config/database');
const { HttpError } = require('../utils/errors');
const { validateTransaction } = require('../utils/validation');

const mapTransaction = (row) => ({
  id: String(row.id),
  title: row.title,
  category: row.category,
  amount: Number(row.amount),
  type: row.type,
  date: row.transaction_date,
  description: row.description || '',
  ...(row.image_uri ? { imageUri: row.image_uri } : {}),
});

async function listTransactions(req, res, next) {
  try {
    const conditions = ['user_id = ?'];
    const values = [req.user.id];
    const { month, type, category } = req.query;

    if (month !== undefined) {
      if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new HttpError(400, 'Month must use YYYY-MM format.');
      }
      conditions.push('transaction_date >= ? AND transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)');
      values.push(`${month}-01`, `${month}-01`);
    }
    if (type !== undefined) {
      if (!['income', 'expense'].includes(type)) {
        throw new HttpError(400, 'Type must be income or expense.');
      }
      conditions.push('type = ?');
      values.push(type);
    }
    if (category !== undefined) {
      if (typeof category !== 'string' || category.trim().length > 80) {
        throw new HttpError(400, 'Category filter must be 80 characters or fewer.');
      }
      conditions.push('category = ?');
      values.push(category.trim());
    }

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const [rows] = await db.execute(
      `SELECT id, title, category, amount, type, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description, image_uri
       FROM transactions WHERE ${conditions.join(' AND ')}
       ORDER BY transaction_date DESC, id DESC LIMIT ? OFFSET ?`,
      [...values, limit, offset],
    );
    return res.json({
      success: true,
      count: rows.length,
      limit,
      offset,
      transactions: rows.map(mapTransaction),
    });
  } catch (error) {
    return next(error);
  }
}

async function getTransaction(req, res, next) {
  try {
    const [rows] = await db.execute(
      `SELECT id, title, category, amount, type, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description, image_uri
       FROM transactions WHERE id = ? AND user_id = ?`,
      [req.params.id, req.user.id],
    );
    if (!rows.length) {
      throw new HttpError(404, 'Transaction not found.');
    }
    return res.json({ success: true, transaction: mapTransaction(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

async function createTransaction(req, res, next) {
  try {
    const transaction = validateTransaction(req.body);
    let insertId;
    try {
      const [result] = await db.execute(
        `INSERT INTO transactions
         (user_id, client_id, title, category, amount, type, transaction_date, description, image_uri)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user.id,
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
      insertId = result.insertId;
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY' || !transaction.clientId) {
        throw error;
      }
      const [existing] = await db.execute(
        `SELECT id, title, category, amount, type,
                DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description, image_uri
         FROM transactions WHERE user_id = ? AND client_id = ?`,
        [req.user.id, transaction.clientId],
      );
      if (!existing.length) {
        throw error;
      }
      return res.json({ success: true, transaction: mapTransaction(existing[0]) });
    }
    const [rows] = await db.execute(
      `SELECT id, title, category, amount, type, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description, image_uri
       FROM transactions WHERE id = ? AND user_id = ?`,
      [insertId, req.user.id],
    );
    return res.status(201).json({ success: true, transaction: mapTransaction(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

async function updateTransaction(req, res, next) {
  try {
    let body = req.body;
    if (body && typeof body === 'object' && !Array.isArray(body) && Object.prototype.hasOwnProperty.call(body, 'id')) {
      if (String(body.id) !== String(req.params.id)) {
        throw new HttpError(400, 'Transaction ID must match the request URL.');
      }
      body = { ...body };
      delete body.id;
    }
    const changes = validateTransaction(body, { partial: true });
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
      `UPDATE transactions SET ${updates.map(([key]) => `${columns[key]} = ?`).join(', ')}
       WHERE id = ? AND user_id = ?`,
      [...updates.map(([key, value]) => value), req.params.id, req.user.id],
    );
    if (!result.affectedRows) {
      const [rows] = await db.execute(
        'SELECT id FROM transactions WHERE id = ? AND user_id = ?',
        [req.params.id, req.user.id],
      );
      if (!rows.length) {
        throw new HttpError(404, 'Transaction not found.');
      }
    }
    return getTransaction(req, res, next);
  } catch (error) {
    return next(error);
  }
}

async function deleteTransaction(req, res, next) {
  try {
    const [result] = await db.execute(
      'DELETE FROM transactions WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id],
    );
    if (!result.affectedRows) {
      throw new HttpError(404, 'Transaction not found.');
    }
    return res.json({ success: true, message: 'Transaction deleted.' });
  } catch (error) {
    return next(error);
  }
}

async function clearTransactions(req, res, next) {
  try {
    const [result] = await db.execute(
      'DELETE FROM transactions WHERE user_id = ?',
      [req.user.id],
    );
    return res.json({ success: true, deletedCount: result.affectedRows });
  } catch (error) {
    return next(error);
  }
}

async function getMonthlySummary(req, res, next) {
  try {
    const month = req.query.month;
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new HttpError(400, 'Month is required and must use YYYY-MM format.');
    }

    const monthStart = `${month}-01`;
    const [totals] = await db.execute(
      `SELECT type, COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE user_id = ? AND transaction_date >= ?
         AND transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)
       GROUP BY type`,
      [req.user.id, monthStart, monthStart],
    );
    const income = Number(totals.find((row) => row.type === 'income')?.total || 0);
    const expenses = Number(totals.find((row) => row.type === 'expense')?.total || 0);
    const [categories] = await db.execute(
      `SELECT category, COALESCE(SUM(amount), 0) AS amount
       FROM transactions
       WHERE user_id = ? AND type = 'expense' AND transaction_date >= ?
         AND transaction_date < DATE_ADD(?, INTERVAL 1 MONTH)
       GROUP BY category ORDER BY amount DESC`,
      [req.user.id, monthStart, monthStart],
    );

    return res.json({
      success: true,
      month,
      income,
      expenses,
      balance: income - expenses,
      categories: categories.map((row) => ({
        category: row.category,
        amount: Number(row.amount),
        percentage: expenses ? (Number(row.amount) / expenses) * 100 : 0,
      })),
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listTransactions,
  getTransaction,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  clearTransactions,
  getMonthlySummary,
};

const db = require('../config/database');
const { HttpError } = require('../utils/errors');
const { cleanString, isIsoDate, parseMoney } = require('../utils/validation');

const moduleSpecs = [
  {
    key: 'categoryBudgets',
    table: 'category_budgets',
    columns: ['id', 'category', 'amount', 'image_uri'],
    fields: ['id', 'category', 'amount', 'imageUri'],
    parse(item, index) {
      return {
        id: requireText(item.id, `categoryBudgets[${index}].id`, 64),
        category: requireText(item.category, `categoryBudgets[${index}].category`, 80),
        amount: requirePositiveAmount(item.amount, `categoryBudgets[${index}].amount`),
        imageUri: optionalImage(item.imageUri, `categoryBudgets[${index}].imageUri`),
      };
    },
    map(row) {
      return { id: row.id, category: row.category, amount: Number(row.amount), ...mapImage(row.image_uri) };
    },
  },
  {
    key: 'goals',
    table: 'savings_goals',
    columns: ['id', 'title', 'target', 'saved', 'image_uri'],
    fields: ['id', 'title', 'target', 'saved', 'imageUri'],
    parse(item, index) {
      const target = requirePositiveAmount(item.target, `goals[${index}].target`);
      const saved = parseMoney(item.saved);
      if (saved === null || saved < 0 || saved > 9999999999) {
        throw new HttpError(400, `goals[${index}].saved must be zero or a positive amount.`);
      }
      return {
        id: requireText(item.id, `goals[${index}].id`, 64),
        title: requireText(item.title, `goals[${index}].title`, 120),
        target,
        saved,
        imageUri: optionalImage(item.imageUri, `goals[${index}].imageUri`),
      };
    },
    map(row) {
      return { id: row.id, title: row.title, target: Number(row.target), saved: Number(row.saved), ...mapImage(row.image_uri) };
    },
  },
  {
    key: 'accounts',
    table: 'finance_accounts',
    columns: ['id', 'name', 'type', 'balance', 'owner_name', 'image_uri'],
    fields: ['id', 'name', 'type', 'balance', 'ownerName', 'imageUri'],
    parse(item, index) {
      const balance = parseMoney(item.balance);
      if (balance === null || Math.abs(balance) > 9999999999) {
        throw new HttpError(400, `accounts[${index}].balance must be a valid amount.`);
      }
      const ownerName = item.ownerName === undefined ? null : cleanString(item.ownerName);
      if (ownerName && ownerName.length > 120) {
        throw new HttpError(400, `accounts[${index}].ownerName must be 120 characters or fewer.`);
      }
      return {
        id: requireText(item.id, `accounts[${index}].id`, 64),
        name: requireText(item.name, `accounts[${index}].name`, 120),
        type: requireText(item.type, `accounts[${index}].type`, 60),
        balance,
        ownerName,
        imageUri: optionalImage(item.imageUri, `accounts[${index}].imageUri`),
      };
    },
    map(row) {
      return {
        id: row.id,
        name: row.name,
        type: row.type,
        balance: Number(row.balance),
        ...(row.owner_name ? { ownerName: row.owner_name } : {}),
        ...mapImage(row.image_uri),
      };
    },
  },
  {
    key: 'bills',
    table: 'bills',
    columns: ['id', 'title', 'amount', 'due_date', 'paid', 'image_uri'],
    fields: ['id', 'title', 'amount', 'dueDate', 'paid', 'imageUri'],
    parse(item, index) {
      if (typeof item.paid !== 'boolean') {
        throw new HttpError(400, `bills[${index}].paid must be true or false.`);
      }
      if (!isIsoDate(item.dueDate)) {
        throw new HttpError(400, `bills[${index}].dueDate must use YYYY-MM-DD format.`);
      }
      return {
        id: requireText(item.id, `bills[${index}].id`, 64),
        title: requireText(item.title, `bills[${index}].title`, 120),
        amount: requirePositiveAmount(item.amount, `bills[${index}].amount`),
        dueDate: item.dueDate,
        paid: item.paid,
        imageUri: optionalImage(item.imageUri, `bills[${index}].imageUri`),
      };
    },
    map(row) {
      return {
        id: row.id,
        title: row.title,
        amount: Number(row.amount),
        dueDate: row.due_date,
        paid: Boolean(row.paid),
        ...mapImage(row.image_uri),
      };
    },
  },
];

function requireText(value, field, maxLength) {
  const text = cleanString(value);
  if (!text || text.length > maxLength) {
    throw new HttpError(400, `${field} must be between 1 and ${maxLength} characters.`);
  }
  return text;
}

function requirePositiveAmount(value, field) {
  const amount = parseMoney(value);
  if (amount === null || amount <= 0 || amount > 9999999999) {
    throw new HttpError(400, `${field} must be a positive number.`);
  }
  return amount;
}

function optionalImage(value, field) {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field} must be a string or null.`);
  }
  if (typeof value === 'string' && value.length > 12000000) {
    throw new HttpError(413, `${field} is too large.`);
  }
  return value ?? null;
}

function mapImage(imageUri) {
  return imageUri ? { imageUri } : {};
}

function parseModuleArray(value, spec) {
  if (!Array.isArray(value) || value.length > 200) {
    throw new HttpError(400, `${spec.key} must be an array of at most 200 items.`);
  }
  const items = value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, `${spec.key}[${index}] must be an object.`);
    }
    return spec.parse(item, index);
  });
  const ids = new Set(items.map((item) => item.id));
  if (ids.size !== items.length) {
    throw new HttpError(400, `${spec.key} cannot contain duplicate IDs.`);
  }
  return items;
}

async function getFinanceModules(req, res, next) {
  try {
    const userId = req.user.id;
    const [categoryBudgets, goals, accounts, bills, preferences] = await Promise.all([
      db.execute('SELECT * FROM category_budgets WHERE user_id = ? ORDER BY id', [userId]),
      db.execute('SELECT * FROM savings_goals WHERE user_id = ? ORDER BY id', [userId]),
      db.execute('SELECT * FROM finance_accounts WHERE user_id = ? ORDER BY id', [userId]),
      db.execute('SELECT * FROM bills WHERE user_id = ? ORDER BY due_date, id', [userId]),
      db.execute('SELECT budget_alerts, bill_alerts FROM notification_preferences WHERE user_id = ?', [userId]),
    ]);

    return res.json({
      success: true,
      financeModules: {
        categoryBudgets: categoryBudgets[0].map(moduleSpecs[0].map),
        goals: goals[0].map(moduleSpecs[1].map),
        accounts: accounts[0].map(moduleSpecs[2].map),
        bills: bills[0].map(moduleSpecs[3].map),
        notificationPreferences: preferences[0].length
          ? {
              budgetAlerts: Boolean(preferences[0][0].budget_alerts),
              billAlerts: Boolean(preferences[0][0].bill_alerts),
            }
          : { budgetAlerts: true, billAlerts: true },
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function saveFinanceModules(req, res, next) {
  let connection;
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'A finance modules object is required.');
    }
    const allowed = new Set([...moduleSpecs.map((spec) => spec.key), 'notificationPreferences']);
    const unexpected = Object.keys(body).filter((key) => !allowed.has(key));
    if (unexpected.length) {
      throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
    }
    const data = Object.fromEntries(
      moduleSpecs.map((spec) => [
        spec.key,
        parseModuleArray(body[spec.key], spec),
      ]),
    );
    const preferences = body.notificationPreferences;
    if (
      !preferences ||
      typeof preferences !== 'object' ||
      typeof preferences.budgetAlerts !== 'boolean' ||
      typeof preferences.billAlerts !== 'boolean'
    ) {
      throw new HttpError(400, 'notificationPreferences must include boolean budgetAlerts and billAlerts.');
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    for (const spec of moduleSpecs) {
      await connection.execute(`DELETE FROM ${spec.table} WHERE user_id = ?`, [req.user.id]);
      for (const item of data[spec.key]) {
        const values = spec.fields.map((field) => {
          if (field === 'imageUri') return item.imageUri;
          if (field === 'ownerName') return item.ownerName;
          if (field === 'dueDate') return item.dueDate;
          return item[field];
        });
        const columns = [...spec.columns, 'user_id'];
        await connection.execute(
          `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          [...values, req.user.id],
        );
      }
    }
    await connection.execute(
      `INSERT INTO notification_preferences (user_id, budget_alerts, bill_alerts)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE budget_alerts = VALUES(budget_alerts), bill_alerts = VALUES(bill_alerts)`,
      [req.user.id, preferences.budgetAlerts, preferences.billAlerts],
    );
    await connection.commit();
    return getFinanceModules(req, res, next);
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    return next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

module.exports = { getFinanceModules, saveFinanceModules, moduleSpecs, parseModuleArray };

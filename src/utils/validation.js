const { HttpError } = require('./errors');

const cleanString = (value) => (typeof value === 'string' ? value.trim() : '');

const normalizeMobile = (value) => String(value || '').replace(/\D/g, '');

const isValidMobile = (value) => /^[6-9]\d{9}$/.test(normalizeMobile(value));

const parseMoney = (value) => {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return null;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
};

const isIsoDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const validateTransaction = (body, { partial = false } = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'A JSON transaction object is required.');
  }

  const allowedFields = new Set([
    'title',
    'category',
    'amount',
    'type',
    'date',
    'description',
    'imageUri',
    'clientId',
  ]);
  const unexpected = Object.keys(body).filter((key) => !allowedFields.has(key));
  if (unexpected.length) {
    throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
  }

  const transaction = {};
  const required = ['title', 'category', 'amount', 'type', 'date'];
  if (!partial) {
    const missing = required.filter((key) => body[key] === undefined);
    if (missing.length) {
      throw new HttpError(400, `Missing required fields: ${missing.join(', ')}`);
    }
  } else if (Object.keys(body).length === 0) {
    throw new HttpError(400, 'Provide at least one field to update.');
  }

  if (body.title !== undefined) {
    transaction.title = cleanString(body.title);
    if (!transaction.title || transaction.title.length > 120) {
      throw new HttpError(400, 'Title must be between 1 and 120 characters.');
    }
  }
  if (body.category !== undefined) {
    transaction.category = cleanString(body.category);
    if (!transaction.category || transaction.category.length > 80) {
      throw new HttpError(400, 'Category must be between 1 and 80 characters.');
    }
  }
  if (body.amount !== undefined) {
    transaction.amount = parseMoney(body.amount);
    if (transaction.amount === null || transaction.amount <= 0 || transaction.amount > 9999999999) {
      throw new HttpError(400, 'Amount must be a positive number.');
    }
  }
  if (body.type !== undefined) {
    transaction.type = cleanString(body.type).toLowerCase();
    if (!['income', 'expense'].includes(transaction.type)) {
      throw new HttpError(400, 'Type must be either income or expense.');
    }
  }
  if (body.date !== undefined) {
    transaction.date = cleanString(body.date);
    if (!isIsoDate(transaction.date)) {
      throw new HttpError(400, 'Date must use YYYY-MM-DD format.');
    }
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > 500) {
      throw new HttpError(400, 'Description must be a string up to 500 characters.');
    }
    transaction.description = body.description.trim();
  }
  if (body.imageUri !== undefined) {
    if (body.imageUri !== null && typeof body.imageUri !== 'string') {
      throw new HttpError(400, 'imageUri must be a string or null.');
    }
    if (typeof body.imageUri === 'string' && body.imageUri.length > 12000000) {
      throw new HttpError(413, 'Receipt image is too large.');
    }
    transaction.imageUri = body.imageUri;
  }
  if (body.clientId !== undefined) {
    transaction.clientId = cleanString(body.clientId);
    if (!transaction.clientId || transaction.clientId.length > 64) {
      throw new HttpError(400, 'clientId must be between 1 and 64 characters.');
    }
  }

  return transaction;
};

module.exports = {
  cleanString,
  normalizeMobile,
  isValidMobile,
  parseMoney,
  isIsoDate,
  validateTransaction,
};

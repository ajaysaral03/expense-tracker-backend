const db = require('../config/database');
const { HttpError } = require('../utils/errors');
const { cleanString, parseMoney } = require('../utils/validation');
const { mapUser } = require('./authController');

async function getProfile(req, res, next) {
  try {
    const [rows] = await db.execute(
      'SELECT id, mobile, name, photo_uri, monthly_budget FROM users WHERE id = ?',
      [req.user.id],
    );
    if (!rows.length) {
      throw new HttpError(404, 'User profile not found.');
    }
    return res.json({ success: true, profile: mapUser(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

async function updateProfile(req, res, next) {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
      throw new HttpError(400, 'Provide at least one profile field to update.');
    }

    const allowed = new Set(['name', 'photo', 'monthlyBudget']);
    const unexpected = Object.keys(body).filter((key) => !allowed.has(key));
    if (unexpected.length) {
      throw new HttpError(400, `Unexpected field: ${unexpected.join(', ')}`);
    }

    const fields = [];
    const values = [];
    if (body.name !== undefined) {
      const name = cleanString(body.name);
      if (name.length > 100) {
        throw new HttpError(400, 'Name must be 100 characters or fewer.');
      }
      fields.push('name = ?');
      values.push(name);
    }
    if (body.photo !== undefined) {
      if (body.photo !== null && typeof body.photo !== 'string') {
        throw new HttpError(400, 'Photo must be a string or null.');
      }
      if (typeof body.photo === 'string' && body.photo.length > 12000000) {
        throw new HttpError(413, 'Profile photo is too large.');
      }
      fields.push('photo_uri = ?');
      values.push(body.photo);
    }
    if (body.monthlyBudget !== undefined) {
      const monthlyBudget = parseMoney(body.monthlyBudget);
      if (monthlyBudget === null || monthlyBudget <= 0 || monthlyBudget > 9999999999) {
        throw new HttpError(400, 'Monthly budget must be a positive number.');
      }
      fields.push('monthly_budget = ?');
      values.push(monthlyBudget);
    }

    values.push(req.user.id);
    await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
    return getProfile(req, res, next);
  } catch (error) {
    return next(error);
  }
}

module.exports = { getProfile, updateProfile };

const db = require('../config/database');
const { HttpError } = require('../utils/errors');

async function requireActiveAccess(req, res, next) {
  try {
    const [users] = await db.execute(
      'SELECT access_status, trial_expires_at > NOW() AS trial_active FROM users WHERE id = ?',
      [req.user.id],
    );
    if (!users.length) {
      throw new HttpError(401, 'The account for this access token no longer exists.');
    }
    if (users[0].access_status !== 'active' && !Number(users[0].trial_active)) {
      throw new HttpError(403, 'Account access is pending payment approval.');
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = requireActiveAccess;

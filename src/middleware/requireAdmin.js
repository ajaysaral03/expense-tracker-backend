const { HttpError } = require('../utils/errors');
const { normalizeMobile, isValidMobile } = require('../utils/validation');

function requireAdmin(req, res, next) {
  const configuredMobile = normalizeMobile(process.env.ADMIN_MOBILE);
  if (!isValidMobile(configuredMobile)) {
    return next(new HttpError(503, 'Admin access is not configured. Set ADMIN_MOBILE in backend/.env.'));
  }
  if (req.user.mobile !== configuredMobile) {
    return next(new HttpError(403, 'This account does not have admin access.'));
  }
  return next();
}

module.exports = requireAdmin;

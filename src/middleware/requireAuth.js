const jwt = require('jsonwebtoken');
const { HttpError } = require('../utils/errors');

function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || '';
  const [scheme, token] = authorization.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(new HttpError(401, 'A bearer access token is required.'));
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload || !Number.isSafeInteger(Number(payload.userId))) {
      throw new Error('Invalid token subject.');
    }
    req.user = { id: Number(payload.userId), mobile: payload.mobile };
    return next();
  } catch (error) {
    if (error instanceof HttpError) {
      return next(error);
    }
    return next(new HttpError(401, 'The access token is invalid or expired.'));
  }
}

module.exports = requireAuth;

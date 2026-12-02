const { HttpError } = require('../utils/errors');

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) {
    console.error(`${req.method} ${req.originalUrl} failed:`, error.message);
  }

  return res.status(status).json({
    success: false,
    message: error instanceof HttpError ? error.message : status >= 500 ? 'Internal server error.' : error.message,
    ...(error.details ? { details: error.details } : {}),
  });
}

module.exports = errorHandler;

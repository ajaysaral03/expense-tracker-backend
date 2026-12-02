const express = require('express');
const cors = require('cors');
const db = require('./config/database');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const financeRoutes = require('./routes/financeRoutes');
const profileRoutes = require('./routes/profileRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const errorHandler = require('./middleware/errorHandler');
const requireAuth = require('./middleware/requireAuth');
const requireActiveAccess = require('./middleware/requireActiveAccess');
const { HttpError } = require('./utils/errors');

const app = express();
app.set('trust proxy', 1);
const allowedOrigins = (process.env.CORS_ORIGINS || '*')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new HttpError(403, 'This origin is not allowed by CORS.'));
  },
}));
app.use(express.json({ limit: '15mb' }));

app.get('/', (req, res) => {
  res.json({ success: true, message: 'TestingApp Expense Tracker API' });
});

app.get('/api/health', async (req, res, next) => {
  try {
    await db.query('SELECT 1');
    return res.json({
      success: true,
      api: 'online',
      database: process.env.DB_NAME || 'expense_tracker',
      mysql: 'connected',
    });
  } catch (error) {
    return next(error);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/subscription', requireAuth, subscriptionRoutes);
app.use('/api/profile', requireAuth, requireActiveAccess, profileRoutes);
app.use('/api', requireAuth, requireActiveAccess, transactionRoutes);
app.use('/api/finance', requireAuth, requireActiveAccess, financeRoutes);

app.use((req, res, next) => next(new HttpError(404, 'API route not found.')));
app.use(errorHandler);

module.exports = app;

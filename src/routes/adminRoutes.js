const express = require('express');
const {
  getOverview,
  listUsers,
  getUserActivity,
  listTransactions,
  listTables,
  listTableRows,
} = require('../controllers/adminController');
const {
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
} = require('../controllers/adminManagementController');
const {
  listAdminPaymentRequests,
  reviewPaymentRequest,
} = require('../controllers/subscriptionController');
const requireAuth = require('../middleware/requireAuth');
const requireAdmin = require('../middleware/requireAdmin');

const router = express.Router();

router.use(requireAuth, requireAdmin);
router.get('/overview', getOverview);
router.get('/subscription-requests', listAdminPaymentRequests);
router.patch('/subscription-requests/:id', reviewPaymentRequest);
router.get('/users', listUsers);
router.get('/users/:id/activity', getUserActivity);
router.post('/users', createUser);
router.patch('/users/:id/access', setUserAccessStatus);
router.patch('/users/:id', updateUser);
router.delete('/users/:id', deleteUser);
router.get('/users/:userId/notification-preferences', getNotificationPreferences);
router.patch('/users/:userId/notification-preferences', updateNotificationPreferences);
router.get('/transactions', listTransactions);
router.post('/transactions', createTransaction);
router.patch('/transactions/:id', updateTransaction);
router.delete('/transactions/:id', deleteTransaction);
router.get('/tables', listTables);
router.get('/tables/:tableName/rows', listTableRows);
router.get('/finance/:module', listFinanceRecords);
router.post('/finance/:module', createFinanceRecord);
router.patch('/finance/:module/:userId/:id', updateFinanceRecord);
router.delete('/finance/:module/:userId/:id', deleteFinanceRecord);

module.exports = router;

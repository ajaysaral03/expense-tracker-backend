const express = require('express');
const {
  listTransactions,
  getTransaction,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  clearTransactions,
  getMonthlySummary,
} = require('../controllers/transactionController');

const router = express.Router();

router.get('/analytics/summary', getMonthlySummary);
router.get('/transactions', listTransactions);
router.post('/transactions', createTransaction);
router.delete('/transactions', clearTransactions);
router.get('/transactions/:id', getTransaction);
router.put('/transactions/:id', updateTransaction);
router.delete('/transactions/:id', deleteTransaction);

module.exports = router;

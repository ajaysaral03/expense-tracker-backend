const express = require('express');
const { getFinanceModules, saveFinanceModules } = require('../controllers/financeController');

const router = express.Router();

router.get('/modules', getFinanceModules);
router.put('/modules', saveFinanceModules);

module.exports = router;

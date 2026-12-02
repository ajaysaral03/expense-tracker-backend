const express = require('express');
const {
  getStatus,
  startFreeTrial,
  createPaymentRequest,
} = require('../controllers/subscriptionController');

const router = express.Router();

router.get('/status', getStatus);
router.post('/trial', startFreeTrial);
router.post('/requests', createPaymentRequest);

module.exports = router;

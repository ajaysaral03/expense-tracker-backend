const express = require('express');
const { sendOtp, verifyOtp } = require('../controllers/authController');

const router = express.Router();

router.post('/otp/send', sendOtp);
router.post('/otp/resend', sendOtp);
router.post('/otp/verify', verifyOtp);

module.exports = router;

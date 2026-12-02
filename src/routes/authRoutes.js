const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { sendOtp, verifyOtp, loginAdmin } = require('../controllers/authController');

const router = express.Router();
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler(req, res) {
    return res.status(429).json({
      success: false,
      message: 'Too many admin login attempts. Try again in 15 minutes.',
    });
  },
});

router.post('/otp/send', sendOtp);
router.post('/otp/resend', sendOtp);
router.post('/otp/verify', verifyOtp);
router.post('/admin/login', adminLoginLimiter, loginAdmin);

module.exports = router;

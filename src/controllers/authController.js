const bcrypt = require('bcryptjs');
const { randomInt, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const sendOtpSms = require('../services/otpDeliveryService');
const { HttpError } = require('../utils/errors');
const { isValidMobile, normalizeMobile } = require('../utils/validation');

const otpTtlMinutes = Number(process.env.OTP_TTL_MINUTES || 2);
const otpResendSeconds = Number(process.env.OTP_RESEND_SECONDS || 30);

async function sendOtp(req, res, next) {
  try {
    const mobile = normalizeMobile(req.body?.mobile);
    if (!isValidMobile(mobile)) {
      throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number.');
    }

    const [existing] = await db.execute(
      'SELECT TIMESTAMPDIFF(SECOND, last_sent_at, NOW()) AS seconds_since_sent FROM otp_verifications WHERE mobile = ?',
      [mobile],
    );
    if (existing.length && Number(existing[0].seconds_since_sent) < otpResendSeconds) {
      const retryAfter = otpResendSeconds - Number(existing[0].seconds_since_sent);
      throw new HttpError(429, `Please wait ${retryAfter} seconds before requesting another OTP.`, { retryAfter });
    }

    const otp = String(randomInt(1000, 10000));
    const codeHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + otpTtlMinutes * 60 * 1000);

    await db.execute(
      `INSERT INTO otp_verifications (mobile, code_hash, expires_at, attempts, last_sent_at)
       VALUES (?, ?, ?, 0, NOW())
       ON DUPLICATE KEY UPDATE
         code_hash = VALUES(code_hash),
         expires_at = VALUES(expires_at),
         attempts = 0,
         last_sent_at = NOW()`,
      [mobile, codeHash, expiresAt],
    );

    if (process.env.NODE_ENV === 'production') {
      await sendOtpSms(mobile, otp);
      return res.json({ success: true, message: 'Verification code sent.' });
    }

    return res.json({
      success: true,
      message: 'Development OTP generated. Configure an SMS provider before production.',
      otp,
    });
  } catch (error) {
    return next(error);
  }
}

async function verifyOtp(req, res, next) {
  let connection;
  let transactionFinished = false;
  try {
    const mobile = normalizeMobile(req.body?.mobile);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!isValidMobile(mobile)) {
      throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number.');
    }
    if (!/^\d{4}$/.test(otp)) {
      throw new HttpError(400, 'Enter the 4-digit OTP.');
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    const [records] = await connection.execute(
      'SELECT code_hash, expires_at, attempts, expires_at <= NOW() AS expired FROM otp_verifications WHERE mobile = ? FOR UPDATE',
      [mobile],
    );

    if (!records.length) {
      throw new HttpError(400, 'OTP not found. Request a new OTP.');
    }

    const record = records[0];
    if (Number(record.expired)) {
      await connection.execute('DELETE FROM otp_verifications WHERE mobile = ?', [mobile]);
      await connection.commit();
      transactionFinished = true;
      throw new HttpError(400, 'OTP expired. Request a new OTP.');
    }

    if (Number(record.attempts) >= 5) {
      await connection.execute('DELETE FROM otp_verifications WHERE mobile = ?', [mobile]);
      await connection.commit();
      transactionFinished = true;
      throw new HttpError(429, 'Maximum OTP attempts reached. Request a new OTP.');
    }

    const matches = await bcrypt.compare(otp, record.code_hash);
    if (!matches) {
      const attempts = Number(record.attempts) + 1;
      if (attempts >= 5) {
        await connection.execute('DELETE FROM otp_verifications WHERE mobile = ?', [mobile]);
        await connection.commit();
        transactionFinished = true;
        throw new HttpError(429, 'Maximum OTP attempts reached. Request a new OTP.');
      }
      await connection.execute(
        'UPDATE otp_verifications SET attempts = ? WHERE mobile = ?',
        [attempts, mobile],
      );
      await connection.commit();
      transactionFinished = true;
      throw new HttpError(401, `Incorrect OTP. ${5 - attempts} attempts remaining.`);
    }

    const [insertResult] = await connection.execute(
      `INSERT INTO users (mobile, access_status) VALUES (?, 'pending')
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [mobile],
    );
    const userId = Number(insertResult.insertId);
    await connection.execute('DELETE FROM otp_verifications WHERE mobile = ?', [mobile]);
    const [users] = await connection.execute(
      'SELECT id, mobile, name, photo_uri, monthly_budget, access_status FROM users WHERE id = ?',
      [userId],
    );
    await connection.commit();
    transactionFinished = true;

    const user = mapUser(users[0]);
    const token = jwt.sign(
      { userId: user.id, mobile: user.mobile },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '30d' },
    );

    return res.json({ success: true, message: 'OTP verified.', token, user });
  } catch (error) {
    if (connection && !transactionFinished) {
      await connection.rollback();
    }
    return next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function loginAdmin(req, res, next) {
  try {
    const configuredMobile = normalizeMobile(process.env.ADMIN_MOBILE);
    const configuredPassword = process.env.ADMIN_PASSWORD || '';
    if (!isValidMobile(configuredMobile) || configuredPassword.length < 16 || configuredPassword.length > 128) {
      throw new HttpError(503, 'Admin password login is not configured.');
    }

    const mobile = normalizeMobile(req.body?.mobile);
    const password = req.body?.password;
    if (!isValidMobile(mobile) || typeof password !== 'string' || password.length === 0 || password.length > 128) {
      throw new HttpError(400, 'Enter the admin mobile number and password.');
    }

    const expectedPassword = Buffer.from(configuredPassword);
    const providedPassword = Buffer.from(password);
    const passwordMatches = expectedPassword.length === providedPassword.length
      && timingSafeEqual(expectedPassword, providedPassword);
    if (mobile !== configuredMobile || !passwordMatches) {
      throw new HttpError(401, 'Invalid admin mobile number or password.');
    }

    const [insertResult] = await db.execute(
      `INSERT INTO users (mobile, access_status) VALUES (?, 'pending')
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [mobile],
    );
    const userId = Number(insertResult.insertId);
    const [users] = await db.execute(
      'SELECT id, mobile, name, photo_uri, monthly_budget, access_status FROM users WHERE id = ?',
      [userId],
    );
    if (!users.length) {
      throw new HttpError(500, 'Admin account could not be loaded.');
    }

    const user = mapUser(users[0]);
    const token = jwt.sign(
      { userId: user.id, mobile: user.mobile },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '30d' },
    );
    return res.json({ success: true, message: 'Admin login successful.', token, user });
  } catch (error) {
    return next(error);
  }
}

function mapUser(row) {
  return {
    id: Number(row.id),
    mobile: row.mobile,
    name: row.name,
    photo: row.photo_uri,
    monthlyBudget: Number(row.monthly_budget),
    accessStatus: row.access_status || 'active',
  };
}

module.exports = { sendOtp, verifyOtp, loginAdmin, mapUser };

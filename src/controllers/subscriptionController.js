const fs = require('node:fs');
const { google } = require('googleapis');
const db = require('../config/database');
const { HttpError } = require('../utils/errors');

const productId = process.env.GOOGLE_PLAY_PRODUCT_ID || 'testingapp_lifetime_499';
const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME || 'com.testingapp';
const price = 499;
let lastGooglePlayConfigError = '';

function getPaymentConfig() {
  const upiId = getConfiguredUpiId();
  const serviceAccountFile = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  const googlePlayEnabled = serviceAccountFile
    ? hasGooglePlayServiceAccount(serviceAccountFile)
    : false;
  return {
    productId,
    price,
    currency: 'INR',
    upiId,
    googlePlayEnabled: googlePlayEnabled && Boolean(packageName && productId),
  };
}

function getConfiguredUpiId() {
  const upiId = process.env.UPI_ID?.trim() || '';
  return /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(upiId) ? upiId : null;
}

function hasGooglePlayServiceAccount(serviceAccountFile) {
  try {
    const credentials = JSON.parse(fs.readFileSync(serviceAccountFile, 'utf8'));
    if (!credentials.client_email || !credentials.private_key) {
      throw new Error('The configured file is missing required service-account credentials.');
    }
    lastGooglePlayConfigError = '';
    return true;
  } catch (error) {
    if (lastGooglePlayConfigError !== error.message) {
      console.error('Google Play service account is unavailable:', error.message);
      lastGooglePlayConfigError = error.message;
    }
    return false;
  }
}

async function getStatus(req, res, next) {
  try {
    const [users] = await db.execute(
      `SELECT mobile, access_status,
              trial_started_at,
              DATE_FORMAT(trial_started_at, '%Y-%m-%d %H:%i:%s') AS trial_started_at_formatted,
              DATE_FORMAT(trial_expires_at, '%Y-%m-%d %H:%i:%s') AS trial_expires_at_formatted,
              trial_expires_at > NOW() AS trial_active
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    if (!users.length) {
      throw new HttpError(404, 'User account not found.');
    }
    if (users[0].mobile !== req.user.mobile) {
      throw new HttpError(401, 'This saved login no longer matches the account. Sign in again.');
    }
    const [requests] = await db.execute(
      `SELECT id, payment_method, product_id, amount, payment_reference,
              verification_status, status, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
              DATE_FORMAT(reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
       FROM subscription_payment_requests
       WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [req.user.id],
    );
    return res.json({
      success: true,
      accessStatus: users[0].access_status,
      trialAvailable: users[0].access_status !== 'active' && !users[0].trial_started_at,
      trialActive: Number(users[0].trial_active) === 1,
      trialStartedAt: users[0].trial_started_at_formatted,
      trialExpiresAt: users[0].trial_expires_at_formatted,
      paymentConfig: getPaymentConfig(),
      paymentRequest: requests.length ? mapPaymentRequest(requests[0]) : null,
    });
  } catch (error) {
    return next(error);
  }
}

async function startFreeTrial(req, res, next) {
  let connection;
  let transactionFinished = false;
  try {
    rejectUnexpectedFields(req.body || {}, []);
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [users] = await connection.execute(
      `SELECT access_status, trial_started_at,
              DATE_FORMAT(trial_started_at, '%Y-%m-%d %H:%i:%s') AS trial_started_at_formatted,
              DATE_FORMAT(trial_expires_at, '%Y-%m-%d %H:%i:%s') AS trial_expires_at_formatted,
              trial_expires_at > NOW() AS trial_active
       FROM users WHERE id = ? FOR UPDATE`,
      [req.user.id],
    );
    if (!users.length) {
      throw new HttpError(404, 'User account not found.');
    }

    const user = users[0];
    if (user.access_status === 'active') {
      throw new HttpError(409, 'This account already has lifetime access.');
    }
    if (user.trial_started_at) {
      if (Number(user.trial_active)) {
        await connection.commit();
        transactionFinished = true;
        return res.json({
          success: true,
          trialActive: true,
          trialStartedAt: user.trial_started_at_formatted,
          trialExpiresAt: user.trial_expires_at_formatted,
        });
      }
      throw new HttpError(409, 'The 7-day free trial has already been used.');
    }

    await connection.execute(
      `UPDATE users
       SET trial_started_at = NOW(), trial_expires_at = DATE_ADD(NOW(), INTERVAL 7 DAY)
       WHERE id = ?`,
      [req.user.id],
    );
    const [trials] = await connection.execute(
      `SELECT DATE_FORMAT(trial_started_at, '%Y-%m-%d %H:%i:%s') AS trial_started_at,
              DATE_FORMAT(trial_expires_at, '%Y-%m-%d %H:%i:%s') AS trial_expires_at,
              trial_expires_at > NOW() AS trial_active
       FROM users WHERE id = ?`,
      [req.user.id],
    );
    await connection.commit();
    transactionFinished = true;
    return res.status(201).json({
      success: true,
      trialActive: Number(trials[0].trial_active) === 1,
      trialStartedAt: trials[0].trial_started_at,
      trialExpiresAt: trials[0].trial_expires_at,
    });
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

async function createPaymentRequest(req, res, next) {
  try {
    const method = req.body?.method;
    if (!['upi', 'google_play'].includes(method)) {
      throw new HttpError(400, 'Payment method must be upi or google_play.');
    }

    const payment = method === 'upi'
      ? await createUpiRequest(req, req.body)
      : await createGooglePlayRequest(req, req.body);
    return res.status(payment.created ? 201 : 200).json({
      success: true,
      paymentRequest: payment.request,
      message: 'Payment request submitted for admin approval.',
    });
  } catch (error) {
    return next(error);
  }
}

async function createUpiRequest(req, body) {
  rejectUnexpectedFields(body, ['method', 'reference']);
  if (!getConfiguredUpiId()) {
    throw new HttpError(503, 'UPI payments are not configured on the server.');
  }
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  if (!/^[A-Za-z0-9._/-]{8,128}$/.test(reference)) {
    throw new HttpError(400, 'Enter a valid UPI transaction reference (8 to 128 letters or numbers).');
  }
  return savePaymentRequest(req.user.id, 'upi', productId, reference, 'manual');
}

async function createGooglePlayRequest(req, body) {
  rejectUnexpectedFields(body, ['method', 'productId', 'purchaseToken']);
  const requestedProductId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const purchaseToken = typeof body.purchaseToken === 'string' ? body.purchaseToken.trim() : '';
  if (requestedProductId !== productId) {
    throw new HttpError(400, 'The Google Play product is not valid for this account.');
  }
  if (purchaseToken.length < 20 || purchaseToken.length > 5000 || /\s/.test(purchaseToken)) {
    throw new HttpError(400, 'The Google Play purchase token is invalid.');
  }

  const purchase = await verifyGooglePlayPurchase(requestedProductId, purchaseToken);
  if (!purchase.acknowledgementState) {
    await acknowledgeGooglePlayPurchase(requestedProductId, purchaseToken);
  }
  return savePaymentRequest(
    req.user.id,
    'google_play',
    requestedProductId,
    purchase.orderId,
    'verified',
  );
}

async function verifyGooglePlayPurchase(requestedProductId, purchaseToken) {
  const serviceAccountFile = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  if (!serviceAccountFile || !packageName) {
    throw new HttpError(503, 'Google Play purchase verification is not configured on the server.');
  }
  const auth = new google.auth.GoogleAuth({
    keyFile: serviceAccountFile,
    scopes: ['https://www.googleapis.com/auth/androidpublisher'],
  });
  const publisher = google.androidpublisher({ version: 'v3', auth });
  let response;
  try {
    response = await publisher.purchases.products.get({
      packageName,
      productId: requestedProductId,
      token: purchaseToken,
    });
  } catch (error) {
    if (Number(error.code) === 400 || Number(error.code) === 404) {
      throw new HttpError(400, 'Google Play could not verify this purchase.');
    }
    throw error;
  }
  if (response.data.purchaseState !== 0 || !response.data.orderId) {
    throw new HttpError(400, 'Google Play reports that this purchase is not complete.');
  }
  return {
    orderId: response.data.orderId,
    acknowledgementState: response.data.acknowledgementState === 1,
  };
}

async function acknowledgeGooglePlayPurchase(requestedProductId, purchaseToken) {
  const auth = new google.auth.GoogleAuth({
    keyFile: process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE,
    scopes: ['https://www.googleapis.com/auth/androidpublisher'],
  });
  const publisher = google.androidpublisher({ version: 'v3', auth });
  await publisher.purchases.products.acknowledge({
    packageName,
    productId: requestedProductId,
    token: purchaseToken,
  });
}

async function savePaymentRequest(userId, method, requestedProductId, reference, verificationStatus) {
  const connection = await db.getConnection();
  let transactionFinished = false;
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute(
      'SELECT access_status FROM users WHERE id = ? FOR UPDATE',
      [userId],
    );
    if (!users.length) {
      throw new HttpError(404, 'User account not found.');
    }
    if (users[0].access_status === 'active') {
      throw new HttpError(409, 'This account already has access.');
    }

    const [existingRequests] = await connection.execute(
      `SELECT id, payment_method, product_id, amount, payment_reference,
              verification_status, status, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
              DATE_FORMAT(reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
       FROM subscription_payment_requests WHERE user_id = ? AND status = 'pending'
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [userId],
    );
    if (existingRequests.length) {
      const request = existingRequests[0];
      if (request.payment_reference === reference) {
        await connection.commit();
        transactionFinished = true;
        return { request: mapPaymentRequest(request), created: false };
      }
      throw new HttpError(409, 'A payment request is already awaiting admin review.');
    }

    const [result] = await connection.execute(
      `INSERT INTO subscription_payment_requests
         (user_id, payment_method, product_id, amount, payment_reference, verification_status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, method, requestedProductId, price, reference, verificationStatus],
    );
    const [requests] = await connection.execute(
      `SELECT id, payment_method, product_id, amount, payment_reference,
              verification_status, status, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
              DATE_FORMAT(reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
       FROM subscription_payment_requests WHERE id = ?`,
      [result.insertId],
    );
    await connection.commit();
    transactionFinished = true;
    return { request: mapPaymentRequest(requests[0]), created: true };
  } catch (error) {
    if (!transactionFinished) {
      await connection.rollback();
    }
    if (error.code === 'ER_DUP_ENTRY') {
      throw new HttpError(409, 'This payment reference has already been submitted.');
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function listAdminPaymentRequests(req, res, next) {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    if (!['all', 'pending', 'approved', 'rejected'].includes(status)) {
      throw new HttpError(400, 'Status must be all, pending, approved, or rejected.');
    }
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 25, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const condition = status === 'all' ? '' : 'WHERE r.status = ?';
    const values = status === 'all' ? [] : [status];
    const [countRows, rows] = await Promise.all([
      db.execute(`SELECT COUNT(*) AS total FROM subscription_payment_requests r ${condition}`, values),
      db.execute(
        `SELECT r.id, r.user_id, u.mobile, u.name, r.payment_method, r.product_id,
                r.amount, r.payment_reference, r.verification_status, r.status,
                DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
                r.reviewed_by_mobile
         FROM subscription_payment_requests r
         JOIN users u ON u.id = r.user_id
         ${condition}
         ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
        [...values, limit, offset],
      ),
    ]);
    return res.json({
      success: true,
      total: Number(countRows[0][0].total),
      limit,
      offset,
      paymentRequests: rows[0].map((row) => ({
        id: Number(row.id),
        userId: Number(row.user_id),
        mobile: row.mobile,
        name: row.name,
        method: row.payment_method,
        productId: row.product_id,
        amount: Number(row.amount),
        reference: row.payment_reference,
        verificationStatus: row.verification_status,
        status: row.status,
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at,
        reviewedBy: row.reviewed_by_mobile,
      })),
    });
  } catch (error) {
    return next(error);
  }
}

async function reviewPaymentRequest(req, res, next) {
  let connection;
  let transactionFinished = false;
  try {
    const id = Number(req.params.id);
    const action = req.body?.action;
    rejectUnexpectedFields(req.body, ['action']);
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new HttpError(400, 'Payment request ID is invalid.');
    }
    if (!['approve', 'reject'].includes(action)) {
      throw new HttpError(400, 'Action must be approve or reject.');
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    const [requests] = await connection.execute(
      `SELECT id, user_id, payment_method, verification_status, status
       FROM subscription_payment_requests WHERE id = ? FOR UPDATE`,
      [id],
    );
    if (!requests.length) {
      throw new HttpError(404, 'Payment request not found.');
    }
    const request = requests[0];
    if (request.status !== 'pending') {
      throw new HttpError(409, 'This payment request has already been reviewed.');
    }
    if (action === 'approve'
      && request.payment_method === 'google_play'
      && request.verification_status !== 'verified') {
      throw new HttpError(409, 'Google Play purchase must be verified before approval.');
    }

    const status = action === 'approve' ? 'approved' : 'rejected';
    await connection.execute(
      `UPDATE subscription_payment_requests
       SET status = ?, reviewed_at = NOW(), reviewed_by_mobile = ?
       WHERE id = ?`,
      [status, req.user.mobile, id],
    );
    if (action === 'approve') {
      await connection.execute(
        `UPDATE users SET access_status = 'active',
         access_granted_at = COALESCE(access_granted_at, NOW()) WHERE id = ?`,
        [request.user_id],
      );
    }
    await connection.commit();
    transactionFinished = true;
    return res.json({ success: true, status, accessGranted: action === 'approve' });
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

function mapPaymentRequest(row) {
  return {
    id: Number(row.id),
    method: row.payment_method,
    productId: row.product_id,
    amount: Number(row.amount),
    reference: row.payment_reference,
    verificationStatus: row.verification_status,
    status: row.status,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
  };
}

function rejectUnexpectedFields(body, allowedFields) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be an object.');
  }
  const unexpected = Object.keys(body).filter((key) => !allowedFields.includes(key));
  if (unexpected.length) {
    throw new HttpError(400, `Unexpected field: ${unexpected[0]}.`);
  }
}

module.exports = {
  getStatus,
  startFreeTrial,
  createPaymentRequest,
  listAdminPaymentRequests,
  reviewPaymentRequest,
  getPaymentConfig,
  verifyGooglePlayPurchase,
  acknowledgeGooglePlayPurchase,
  savePaymentRequest,
};

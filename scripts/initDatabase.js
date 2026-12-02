require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const getDatabaseSslOptions = require('../src/config/databaseSsl');

const databaseName = process.env.DB_NAME || 'expense_tracker';

async function initializeDatabase() {
  if (!/^[a-zA-Z0-9_]+$/.test(databaseName)) {
    throw new Error('DB_NAME may contain only letters, numbers, and underscores.');
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
    ssl: getDatabaseSslOptions(),
  });

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await connection.changeUser({ database: databaseName });

    const schema = await fs.readFile(
      path.join(__dirname, '..', 'database', 'schema.sql'),
      'utf8',
    );
    const statements = schema
      .split(';')
      .map((statement) => statement.trim())
      .filter(Boolean);

    for (const statement of statements) {
      await connection.query(statement);
    }

    await ensureTransactionClientIdColumn(connection, databaseName);
    await ensureSubscriptionAccessColumns(connection, databaseName);
    console.log(`Database "${databaseName}" is ready.`);
  } finally {
    await connection.end();
  }
}

async function ensureTransactionClientIdColumn(connection, database) {
  const [columns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'transactions' AND COLUMN_NAME = 'client_id'`,
    [database],
  );
  if (!columns.length) {
    await connection.query('ALTER TABLE transactions ADD COLUMN client_id VARCHAR(64) NULL AFTER user_id');
  }

  const [indexes] = await connection.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'transactions'
       AND INDEX_NAME = 'uq_transactions_user_client_id'`,
    [database],
  );
  if (!indexes.length) {
    await connection.query(
      'ALTER TABLE transactions ADD UNIQUE KEY uq_transactions_user_client_id (user_id, client_id)',
    );
  }
}

async function ensureSubscriptionAccessColumns(connection, database) {
  const [columns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'
       AND COLUMN_NAME IN ('access_status', 'access_granted_at', 'trial_started_at', 'trial_expires_at')`,
    [database],
  );
  const columnNames = new Set(columns.map((column) => column.COLUMN_NAME));
  if (!columnNames.has('access_status')) {
    await connection.query(
      "ALTER TABLE users ADD COLUMN access_status ENUM('active', 'pending') NOT NULL DEFAULT 'active' AFTER monthly_budget",
    );
  }
  if (!columnNames.has('access_granted_at')) {
    await connection.query(
      'ALTER TABLE users ADD COLUMN access_granted_at DATETIME NULL AFTER access_status',
    );
  }
  if (!columnNames.has('trial_started_at')) {
    await connection.query(
      'ALTER TABLE users ADD COLUMN trial_started_at DATETIME NULL AFTER access_granted_at',
    );
  }
  if (!columnNames.has('trial_expires_at')) {
    await connection.query(
      'ALTER TABLE users ADD COLUMN trial_expires_at DATETIME NULL AFTER trial_started_at',
    );
  }
}

initializeDatabase().catch((error) => {
  console.error('Database initialization failed:', error.message);
  process.exitCode = 1;
});

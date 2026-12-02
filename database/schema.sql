CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile CHAR(10) NOT NULL,
  name VARCHAR(100) NOT NULL DEFAULT '',
  photo_uri MEDIUMTEXT NULL,
  monthly_budget DECIMAL(12, 2) NOT NULL DEFAULT 30000.00,
  access_status ENUM('active', 'pending') NOT NULL DEFAULT 'active',
  access_granted_at DATETIME NULL,
  trial_started_at DATETIME NULL,
  trial_expires_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_mobile (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_payment_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  payment_method ENUM('upi', 'google_play') NOT NULL,
  product_id VARCHAR(80) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL DEFAULT 499.00,
  payment_reference VARCHAR(128) NOT NULL,
  verification_status ENUM('manual', 'verified') NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  reviewed_by_mobile CHAR(10) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_payment_reference (payment_reference),
  KEY idx_subscription_requests_user_status (user_id, status, id),
  KEY idx_subscription_requests_status_created (status, created_at),
  CONSTRAINT chk_subscription_payment_amount CHECK (amount > 0),
  CONSTRAINT fk_subscription_requests_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_verifications (
  mobile CHAR(10) NOT NULL,
  code_hash VARCHAR(100) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_sent_at DATETIME NOT NULL,
  PRIMARY KEY (mobile),
  CONSTRAINT chk_otp_attempts CHECK (attempts <= 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  client_id VARCHAR(64) NULL,
  title VARCHAR(120) NOT NULL,
  category VARCHAR(80) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  type ENUM('income', 'expense') NOT NULL,
  transaction_date DATE NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  image_uri MEDIUMTEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_transactions_user_client_id (user_id, client_id),
  KEY idx_transactions_user_date (user_id, transaction_date),
  KEY idx_transactions_user_type (user_id, type),
  CONSTRAINT chk_transactions_amount CHECK (amount > 0),
  CONSTRAINT fk_transactions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS category_budgets (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(80) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  image_uri MEDIUMTEXT NULL,
  PRIMARY KEY (user_id, id),
  CONSTRAINT chk_category_budget_amount CHECK (amount > 0),
  CONSTRAINT fk_category_budgets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS savings_goals (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  target DECIMAL(12, 2) NOT NULL,
  saved DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  image_uri MEDIUMTEXT NULL,
  PRIMARY KEY (user_id, id),
  CONSTRAINT chk_savings_goal_target CHECK (target > 0),
  CONSTRAINT chk_savings_goal_saved CHECK (saved >= 0),
  CONSTRAINT fk_savings_goals_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS finance_accounts (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  type VARCHAR(60) NOT NULL,
  balance DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  owner_name VARCHAR(120) NULL,
  image_uri MEDIUMTEXT NULL,
  PRIMARY KEY (user_id, id),
  CONSTRAINT fk_finance_accounts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bills (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  due_date DATE NOT NULL,
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  image_uri MEDIUMTEXT NULL,
  PRIMARY KEY (user_id, id),
  KEY idx_bills_user_due_date (user_id, due_date),
  CONSTRAINT chk_bills_amount CHECK (amount > 0),
  CONSTRAINT fk_bills_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  budget_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  bill_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_notification_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

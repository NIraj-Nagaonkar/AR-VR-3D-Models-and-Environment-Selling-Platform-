const mysql = require("mysql2/promise");
const { logger } = require("./logger");

let pool = null;
let mysqlConnected = false;
let expiryTimer = null;

function isLoopbackHost(host) {
  const h = String(host || "").trim().toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

function getMySQLConfig(withDatabase = true) {
  const host = process.env.MYSQL_HOST || "127.0.0.1";
  const isLocal = isLoopbackHost(host);
  const cfg = {
    host,
    port: parseInt(process.env.MYSQL_PORT, 10) || 3306,
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "",
    // MySQL 8 caching_sha2_password requires TLS or public key retrieval.
    // Enable automatically only for loopback hosts so remote connections stay protected.
    allowPublicKeyRetrieval:
      isLocal || process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
  };
  const useSSL =
    process.env.MYSQL_SSL === "true" ||
    (process.env.MYSQL_SSL !== "false" && !isLocal && process.env.NODE_ENV === "production");
  if (useSSL) {
    cfg.ssl = {
      rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== "false",
    };
    if (process.env.MYSQL_CA_CERT) {
      cfg.ssl.ca = process.env.MYSQL_CA_CERT.replace(/\\n/g, "\n");
    }
  }
  if (withDatabase) {
    cfg.database = process.env.MYSQL_DATABASE || "ar_vr_payment";
  }
  return cfg;
}

async function columnExists(dbPool, dbName, tableName, colName) {
  const [rows] = await dbPool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [dbName, tableName, colName]
  );
  return rows.length > 0;
}

async function ensureColumn(dbPool, dbName, tableName, colName, addSql) {
  const exists = await columnExists(dbPool, dbName, tableName, colName);
  if (!exists) {
    await dbPool.query(`ALTER TABLE \`${tableName}\` ${addSql}`);
  }
}

async function ensureIndex(dbPool, dbName, tableName, indexName, addSql) {
  const [rows] = await dbPool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [dbName, tableName, indexName]
  );
  if (rows.length === 0) {
    await dbPool.query(`ALTER TABLE \`${tableName}\` ${addSql}`);
  }
}

async function ensureSchema(dbPool, dbName) {
  // 1. payment_intents
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_intents (
      id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      payment_id          VARCHAR(36)   NOT NULL,
      user_id             VARCHAR(64)   NOT NULL,
      user_email          VARCHAR(160)  NOT NULL,
      mode                ENUM('cart','orders') NOT NULL DEFAULT 'cart',
      amount              DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      amount_captured     DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      amount_refunded     DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      currency            CHAR(3)       NOT NULL DEFAULT 'INR',
      item_count          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      order_refs_json     JSON          NOT NULL,
      signature_token     VARCHAR(128)  NOT NULL,
      status              ENUM('PENDING','PROCESSING','CAPTURED','FAILED','EXPIRED',
                               'CANCELLED','PARTIALLY_REFUNDED','REFUNDED')
                          NOT NULL DEFAULT 'PENDING',
      attempt_count       TINYINT UNSIGNED NOT NULL DEFAULT 0,
      max_attempts        TINYINT UNSIGNED NOT NULL DEFAULT 3,
      last_failure_reason VARCHAR(255)  NULL,
      client_ip           VARCHAR(64)   NOT NULL DEFAULT '',
      expires_at          DATETIME      NOT NULL,
      captured_at         DATETIME      NULL,
      created_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at          TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_intents_payment_id (payment_id),
      KEY idx_intents_user   (user_id, created_at),
      KEY idx_intents_status (status, expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // Non-destructive upgrades if table came from earlier minimal schema
  await ensureColumn(dbPool, dbName, "payment_intents", "mode", "ADD COLUMN mode ENUM('cart','orders') NOT NULL DEFAULT 'cart' AFTER user_email");
  await ensureColumn(dbPool, dbName, "payment_intents", "amount_captured", "ADD COLUMN amount_captured DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount");
  await ensureColumn(dbPool, dbName, "payment_intents", "amount_refunded", "ADD COLUMN amount_refunded DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount_captured");
  await ensureColumn(dbPool, dbName, "payment_intents", "item_count", "ADD COLUMN item_count SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER currency");
  await ensureColumn(dbPool, dbName, "payment_intents", "attempt_count", "ADD COLUMN attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER status");
  await ensureColumn(dbPool, dbName, "payment_intents", "max_attempts", "ADD COLUMN max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 3 AFTER attempt_count");
  await ensureColumn(dbPool, dbName, "payment_intents", "last_failure_reason", "ADD COLUMN last_failure_reason VARCHAR(255) NULL AFTER max_attempts");
  await ensureColumn(dbPool, dbName, "payment_intents", "client_ip", "ADD COLUMN client_ip VARCHAR(64) NOT NULL DEFAULT '' AFTER last_failure_reason");
  await ensureColumn(dbPool, dbName, "payment_intents", "captured_at", "ADD COLUMN captured_at DATETIME NULL AFTER expires_at");
  await ensureColumn(dbPool, dbName, "payment_intents", "amount_paise", "ADD COLUMN amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount");
  await ensureColumn(dbPool, dbName, "payment_intents", "amount_captured_paise", "ADD COLUMN amount_captured_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount_captured");
  await ensureColumn(dbPool, dbName, "payment_intents", "amount_refunded_paise", "ADD COLUMN amount_refunded_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount_refunded");
  await dbPool.query(`
    ALTER TABLE payment_intents
    MODIFY COLUMN currency CHAR(3) NOT NULL DEFAULT 'INR',
    MODIFY COLUMN status ENUM('PENDING','PROCESSING','CAPTURED','FAILED','EXPIRED','CANCELLED','PARTIALLY_REFUNDED','REFUNDED') NOT NULL DEFAULT 'PENDING'
  `);
  await dbPool.query(`UPDATE payment_intents SET amount_captured = amount WHERE status = 'CAPTURED' AND amount_captured = 0 AND amount > 0`);
  await dbPool.query(`UPDATE payment_intents SET amount_paise = ROUND(amount * 100) WHERE amount_paise = 0 AND amount > 0`);
  await dbPool.query(`UPDATE payment_intents SET amount_captured_paise = ROUND(amount_captured * 100) WHERE amount_captured_paise = 0 AND amount_captured > 0`);
  await dbPool.query(`UPDATE payment_intents SET amount_refunded_paise = ROUND(amount_refunded * 100) WHERE amount_refunded_paise = 0 AND amount_refunded > 0`);

  // 2. payment_intent_items
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_intent_items (
      id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      payment_id    VARCHAR(36)   NOT NULL,
      line_no       SMALLINT UNSIGNED NOT NULL,
      item_type     ENUM('product','order') NOT NULL,
      product_id    VARCHAR(64)   NULL,
      order_id      VARCHAR(36)   NULL,
      title         VARCHAR(200)  NOT NULL,
      category      VARCHAR(80)   NOT NULL DEFAULT '3D Model',
      quantity      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
      unit_price    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      line_amount   DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_item_line (payment_id, line_no),
      KEY idx_item_product (product_id),
      KEY idx_item_order   (order_id),
      CONSTRAINT fk_item_intent FOREIGN KEY (payment_id)
        REFERENCES payment_intents (payment_id) ON UPDATE CASCADE ON DELETE CASCADE,
      CONSTRAINT chk_item_qty    CHECK (quantity BETWEEN 1 AND 99),
      CONSTRAINT chk_item_amount CHECK (unit_price >= 0 AND line_amount >= 0),
      CONSTRAINT chk_item_ref    CHECK (product_id IS NOT NULL OR order_id IS NOT NULL)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  await ensureColumn(dbPool, dbName, "payment_intent_items", "unit_price_paise", "ADD COLUMN unit_price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER unit_price");
  await ensureColumn(dbPool, dbName, "payment_intent_items", "line_amount_paise", "ADD COLUMN line_amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER line_amount");
  await dbPool.query(`UPDATE payment_intent_items SET unit_price_paise = ROUND(unit_price * 100) WHERE unit_price_paise = 0 AND unit_price > 0`);
  await dbPool.query(`UPDATE payment_intent_items SET line_amount_paise = ROUND(line_amount * 100) WHERE line_amount_paise = 0 AND line_amount > 0`);

  // 3. payment_attempts
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_attempts (
      id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      attempt_id       VARCHAR(36)   NOT NULL,
      payment_id       VARCHAR(36)   NOT NULL,
      attempt_no       TINYINT UNSIGNED NOT NULL,
      idempotency_key  VARCHAR(80)   NOT NULL,
      method           ENUM('card','upi','netbanking','free') NOT NULL,
      masked_account   VARCHAR(64)   NOT NULL DEFAULT '',
      card_brand       VARCHAR(20)   NULL,
      bank_code        VARCHAR(12)   NULL,
      amount           DECIMAL(12,2) NOT NULL,
      status           ENUM('INITIATED','SUCCEEDED','FAILED') NOT NULL DEFAULT 'INITIATED',
      failure_code     VARCHAR(48)   NULL,
      failure_message  VARCHAR(255)  NULL,
      gateway_ref      VARCHAR(64)   NOT NULL DEFAULT '',
      ip_address       VARCHAR(64)   NOT NULL DEFAULT '',
      user_agent       VARCHAR(255)  NOT NULL DEFAULT '',
      created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at     DATETIME      NULL,
      UNIQUE KEY uq_attempt_id   (attempt_id),
      UNIQUE KEY uq_attempt_idem (idempotency_key),
      UNIQUE KEY uq_attempt_no   (payment_id, attempt_no),
      KEY idx_attempt_status (status, created_at),
      CONSTRAINT fk_attempt_intent FOREIGN KEY (payment_id)
        REFERENCES payment_intents (payment_id) ON UPDATE CASCADE ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  await ensureIndex(dbPool, dbName, "payment_attempts", "uq_attempt_idem", "ADD UNIQUE KEY uq_attempt_idem (idempotency_key)");
  await ensureColumn(dbPool, dbName, "payment_attempts", "amount_paise", "ADD COLUMN amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount");
  await dbPool.query(`UPDATE payment_attempts SET amount_paise = ROUND(amount * 100) WHERE amount_paise = 0 AND amount > 0`);

  // 4. payment_transactions
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      transaction_id   VARCHAR(36)   NOT NULL,
      payment_id       VARCHAR(36)   NOT NULL,
      attempt_id       VARCHAR(36)   NULL,
      order_id         VARCHAR(36)   NOT NULL,
      user_id          VARCHAR(64)   NOT NULL,
      user_email       VARCHAR(160)  NOT NULL,
      method           ENUM('card','upi','netbanking','free') NOT NULL,
      masked_account   VARCHAR(64)   NOT NULL DEFAULT '',
      amount           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      refunded_amount  DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      currency         CHAR(3)       NOT NULL DEFAULT 'INR',
      idempotency_key  VARCHAR(80)   NOT NULL,
      status           ENUM('CAPTURED','FAILED','PARTIALLY_REFUNDED','REFUNDED') NOT NULL DEFAULT 'CAPTURED',
      gateway_ref      VARCHAR(64)   NOT NULL DEFAULT '',
      created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_txn_id   (transaction_id),
      UNIQUE KEY uq_txn_idem (idempotency_key),
      UNIQUE KEY uq_txn_payment_order (payment_id, order_id),
      KEY idx_txn_user    (user_id, created_at),
      KEY idx_txn_order   (order_id),
      KEY idx_txn_status  (status, created_at),
      CONSTRAINT fk_txn_intent  FOREIGN KEY (payment_id)
        REFERENCES payment_intents (payment_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      CONSTRAINT fk_txn_attempt FOREIGN KEY (attempt_id)
        REFERENCES payment_attempts (attempt_id) ON UPDATE CASCADE ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  await ensureColumn(dbPool, dbName, "payment_transactions", "attempt_id", "ADD COLUMN attempt_id VARCHAR(36) NULL AFTER payment_id");
  await ensureColumn(dbPool, dbName, "payment_transactions", "refunded_amount", "ADD COLUMN refunded_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER amount");
  await ensureColumn(dbPool, dbName, "payment_transactions", "updated_at", "ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at");
  await dbPool.query(`
    ALTER TABLE payment_transactions
    MODIFY COLUMN currency CHAR(3) NOT NULL DEFAULT 'INR',
    MODIFY COLUMN status ENUM('CAPTURED','FAILED','PARTIALLY_REFUNDED','REFUNDED') NOT NULL DEFAULT 'CAPTURED'
  `);
  await ensureIndex(dbPool, dbName, "payment_transactions", "uq_txn_idem", "ADD UNIQUE KEY uq_txn_idem (idempotency_key)");
  await ensureIndex(dbPool, dbName, "payment_transactions", "uq_txn_payment_order", "ADD UNIQUE KEY uq_txn_payment_order (payment_id, order_id)");
  await ensureColumn(dbPool, dbName, "payment_transactions", "amount_paise", "ADD COLUMN amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount");
  await ensureColumn(dbPool, dbName, "payment_transactions", "refunded_amount_paise", "ADD COLUMN refunded_amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER refunded_amount");
  await dbPool.query(`UPDATE payment_transactions SET amount_paise = ROUND(amount * 100) WHERE amount_paise = 0 AND amount > 0`);
  await dbPool.query(`UPDATE payment_transactions SET refunded_amount_paise = ROUND(refunded_amount * 100) WHERE refunded_amount_paise = 0 AND refunded_amount > 0`);

  // 5. payment_refunds
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_refunds (
      id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      refund_id        VARCHAR(36)   NOT NULL,
      payment_id       VARCHAR(36)   NOT NULL,
      transaction_id   VARCHAR(36)   NULL,
      amount           DECIMAL(12,2) NOT NULL,
      currency         CHAR(3)       NOT NULL DEFAULT 'INR',
      reason           VARCHAR(300)  NOT NULL DEFAULT '',
      status           ENUM('REQUESTED','PROCESSING','PROCESSED','FAILED') NOT NULL DEFAULT 'REQUESTED',
      initiated_by     VARCHAR(64)   NOT NULL,
      gateway_ref      VARCHAR(64)   NOT NULL DEFAULT '',
      failure_message  VARCHAR(255)  NULL,
      created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      processed_at     DATETIME      NULL,
      UNIQUE KEY uq_refund_id (refund_id),
      KEY idx_refund_payment (payment_id, created_at),
      KEY idx_refund_status  (status),
      CONSTRAINT fk_refund_intent FOREIGN KEY (payment_id)
        REFERENCES payment_intents (payment_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      CONSTRAINT fk_refund_txn FOREIGN KEY (transaction_id)
        REFERENCES payment_transactions (transaction_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      CONSTRAINT chk_refund_amount CHECK (amount > 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  await ensureColumn(dbPool, dbName, "payment_refunds", "amount_paise", "ADD COLUMN amount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER amount");
  await dbPool.query(`UPDATE payment_refunds SET amount_paise = ROUND(amount * 100) WHERE amount_paise = 0 AND amount > 0`);

  // 6. payment_gateway_events
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_gateway_events (
      id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      gateway          VARCHAR(24)   NOT NULL DEFAULT 'mock',
      gateway_event_id VARCHAR(80)   NOT NULL,
      event_type       VARCHAR(64)   NOT NULL,
      payment_id       VARCHAR(36)   NULL,
      gateway_ref      VARCHAR(64)   NULL,
      payload          JSON          NOT NULL,
      signature_valid  TINYINT(1)    NOT NULL DEFAULT 0,
      processing_status ENUM('RECEIVED','PROCESSED','IGNORED','ERROR') NOT NULL DEFAULT 'RECEIVED',
      error_message    VARCHAR(255)  NULL,
      received_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      processed_at     DATETIME      NULL,
      UNIQUE KEY uq_gateway_event (gateway, gateway_event_id),
      KEY idx_event_payment (payment_id),
      KEY idx_event_status  (processing_status, received_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 7. payment_audit_logs
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS payment_audit_logs (
      id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      payment_id     VARCHAR(36)   NOT NULL,
      actor_user_id  VARCHAR(64)   NOT NULL,
      actor_role     ENUM('customer','admin','system','gateway') NOT NULL DEFAULT 'customer',
      event_type     VARCHAR(48)   NOT NULL,
      from_status    VARCHAR(24)   NULL,
      to_status      VARCHAR(24)   NULL,
      detail         VARCHAR(500)  NOT NULL DEFAULT '',
      ip_address     VARCHAR(64)   NOT NULL DEFAULT '',
      created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audit_payment (payment_id, created_at),
      KEY idx_audit_event   (event_type, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  await ensureColumn(dbPool, dbName, "payment_audit_logs", "actor_role", "ADD COLUMN actor_role ENUM('customer','admin','system','gateway') NOT NULL DEFAULT 'customer' AFTER actor_user_id");
  await ensureColumn(dbPool, dbName, "payment_audit_logs", "from_status", "ADD COLUMN from_status VARCHAR(24) NULL AFTER event_type");
  await ensureColumn(dbPool, dbName, "payment_audit_logs", "to_status", "ADD COLUMN to_status VARCHAR(24) NULL AFTER from_status");

  // 8. Reporting views
  await dbPool.query(`
    CREATE OR REPLACE VIEW v_payment_overview AS
    SELECT
      pi.payment_id,
      pi.user_id,
      pi.user_email,
      pi.mode,
      pi.status,
      pi.amount,
      pi.amount_captured,
      pi.amount_refunded,
      pi.amount_captured - pi.amount_refunded AS net_amount,
      pi.currency,
      pi.item_count,
      pi.attempt_count,
      (SELECT a.method FROM payment_attempts a
        WHERE a.payment_id = pi.payment_id AND a.status = 'SUCCEEDED' LIMIT 1) AS paid_with,
      pi.created_at,
      pi.captured_at
    FROM payment_intents pi;
  `);

  await dbPool.query(`
    CREATE OR REPLACE VIEW v_revenue_daily AS
    SELECT
      DATE(t.created_at) AS day,
      COUNT(*) AS transactions,
      SUM(t.amount) AS gross,
      SUM(t.refunded_amount) AS refunded,
      SUM(t.amount - t.refunded_amount) AS net
    FROM payment_transactions t
    WHERE t.status IN ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED')
    GROUP BY DATE(t.created_at);
  `);
}

function startExpirySweeper(dbPool) {
  if (expiryTimer) clearInterval(expiryTimer);
  expiryTimer = setInterval(async () => {
    try {
      await dbPool.query(
        `UPDATE payment_intents SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at < NOW()`
      );
    } catch {
      // Ignore transient sweeper errors
    }
  }, 60 * 1000);
  if (typeof expiryTimer.unref === "function") expiryTimer.unref();
}

async function initMySQL() {
  const dbName = process.env.MYSQL_DATABASE || "ar_vr_payment";
  if (process.env.NODE_ENV === "production" && !process.env.MYSQL_HOST) {
    mysqlConnected = false;
    logger.warn("MYSQL_HOST is not set in production; skipping MySQL payment database connection");
    return null;
  }
  try {
    if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
      throw new Error(`Invalid MYSQL_DATABASE identifier: ${dbName}`);
    }

    // Try connecting directly to the target database first so managed cloud
    // providers without CREATE DATABASE privileges (Aiven, TiDB, etc.) work.
    pool = mysql.createPool(getMySQLConfig(true));
    try {
      await pool.query("SELECT 1");
    } catch (connectErr) {
      await pool.end().catch(() => {});
      pool = null;
      if (connectErr.code !== "ER_BAD_DB_ERROR") {
        throw connectErr;
      }
      const bootstrapConn = await mysql.createConnection(getMySQLConfig(false));
      try {
        await bootstrapConn.query(
          `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
      } finally {
        await bootstrapConn.end();
      }
      pool = mysql.createPool(getMySQLConfig(true));
      await pool.query("SELECT 1");
    }

    await ensureSchema(pool, dbName);
    startExpirySweeper(pool);
    mysqlConnected = true;
    logger.info({ host: process.env.MYSQL_HOST || "127.0.0.1", database: dbName }, "MySQL connected");
    return pool;
  } catch (err) {
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }
    mysqlConnected = false;
    logger.warn({ code: err.code, message: err.message }, "MySQL connection unavailable; check MYSQL_HOST / MYSQL_USER / MYSQL_PASSWORD / MYSQL_SSL in env");
    return null;
  }
}

function getMySQLPool() {
  return mysqlConnected ? pool : null;
}

function isMySQLConnected() {
  return mysqlConnected;
}

module.exports = {
  initMySQL,
  getMySQLPool,
  isMySQLConnected,
};

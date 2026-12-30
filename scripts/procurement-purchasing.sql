-- Additive migration. Run before deploying the purchasing feature. No order/payment rows are rewritten.
-- Matches the verified production orders/admin collation. InnoDB is required for row locking.
CREATE TABLE IF NOT EXISTS procurement_order_counter (
 id INT NOT NULL PRIMARY KEY,
 nextNumber INT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO procurement_order_counter (id,nextNumber) VALUES (1,2001);
CREATE TABLE IF NOT EXISTS procurement_purchasing (
 pidOrder VARCHAR(191) NOT NULL PRIMARY KEY,
 orderNumber INT NOT NULL UNIQUE,
 approvedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 buyerId VARCHAR(191) NULL,
 claimedAt DATETIME(3) NULL,
 handedOverAt DATETIME(3) NULL,
 state VARCHAR(24) NOT NULL DEFAULT 'OPEN',
 revision INT NOT NULL DEFAULT 0,
 INDEX procurement_buyer_active (buyerId,state),
 INDEX procurement_purchasing_queue (state,orderNumber)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS procurement_purchasing_events (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 pidOrder VARCHAR(191) NOT NULL,
 actorId VARCHAR(191) NOT NULL,
 kind VARCHAR(32) NOT NULL,
 buyerId VARCHAR(191) NULL,
 note TEXT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX procurement_purchasing_history (pidOrder,createdAt,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS procurement_buyer_emails (
 id VARCHAR(64) NOT NULL PRIMARY KEY,
 pidOrder VARCHAR(191) NOT NULL,
 buyerId VARCHAR(191) NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
 attempts INT NOT NULL DEFAULT 0,
 availableAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 claimedAt DATETIME(3) NULL,
 sentAt DATETIME(3) NULL,
 UNIQUE KEY procurement_buyer_notice_once (pidOrder,buyerId),
 INDEX procurement_buyer_email_queue (status,availableAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

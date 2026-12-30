-- Apply after procurement-purchasing.sql. Additive; never rewrites customer payments or quotes.
CREATE TABLE IF NOT EXISTS procurement_operations (
 pidOrder VARCHAR(191) NOT NULL PRIMARY KEY,
 revision INT NOT NULL DEFAULT 0,
 budgetState VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
 fundingState VARCHAR(24) NOT NULL DEFAULT 'AWAITING_BUDGET',
 warehouseState VARCHAR(24) NOT NULL DEFAULT 'AWAITING_GOODS',
 data JSON NOT NULL,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX procurement_operations_queue (budgetState,fundingState,warehouseState)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS procurement_operation_events (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 pidOrder VARCHAR(191) NOT NULL,
 revision INT NOT NULL,
 actorId VARCHAR(191) NOT NULL,
 action VARCHAR(40) NOT NULL,
 payload JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY procurement_operation_revision (pidOrder,revision),
 INDEX procurement_operation_history (pidOrder,createdAt,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS procurement_buyer_funding (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 pidOrder VARCHAR(191) NOT NULL,
 buyerId VARCHAR(191) NOT NULL,
 budgetVersion INT NOT NULL,
 kind VARCHAR(16) NOT NULL,
 amountRmb DECIMAL(14,2) NOT NULL,
 reference VARCHAR(160) NOT NULL,
 referenceKey CHAR(64) NOT NULL,
 recordedBy VARCHAR(191) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY procurement_funding_reference (pidOrder,referenceKey),
 INDEX procurement_funding_order (pidOrder,createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS procurement_operations_emails (
 id CHAR(64) NOT NULL PRIMARY KEY,
 pidOrder VARCHAR(191) NOT NULL,
 recipientId VARCHAR(191) NOT NULL,
 kind VARCHAR(32) NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
 attempts INT NOT NULL DEFAULT 0,
 availableAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 claimedAt DATETIME(3) NULL,
 sentAt DATETIME(3) NULL,
 INDEX procurement_operations_email_queue (status,availableAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

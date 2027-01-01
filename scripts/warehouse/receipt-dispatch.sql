-- Additive. Apply to isolated preview first. No historical records are changed.
CREATE TABLE IF NOT EXISTS warehouse_workspaces (
 id VARCHAR(80) PRIMARY KEY,
 originKind VARCHAR(24) NOT NULL,
 originId VARCHAR(191) NOT NULL,
 pidUser VARCHAR(191) NOT NULL,
 revision INT UNSIGNED NOT NULL DEFAULT 0,
 data LONGTEXT NOT NULL,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY warehouse_origin(originKind,originId),
 KEY warehouse_customer(pidUser,updatedAt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS warehouse_events (
 id VARCHAR(80) PRIMARY KEY,
 workspaceId VARCHAR(80) NOT NULL,
 revision INT UNSIGNED NOT NULL,
 actorId VARCHAR(191) NOT NULL,
 actorKind VARCHAR(24) NOT NULL,
 action VARCHAR(48) NOT NULL,
 summary VARCHAR(500) NOT NULL,
 payload LONGTEXT NOT NULL,
 customerVisible BOOLEAN NOT NULL DEFAULT FALSE,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY warehouse_event_revision(workspaceId,revision),
 KEY warehouse_event_timeline(workspaceId,createdAt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS warehouse_photos (
 id VARCHAR(80) PRIMARY KEY,
 workspaceId VARCHAR(80) NOT NULL,
 receiptId VARCHAR(80) NOT NULL,
 asset VARCHAR(255) NOT NULL,
 name VARCHAR(160) NOT NULL,
 mime VARCHAR(40) NOT NULL,
 bytes INT UNSIGNED NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
 uploadedBy VARCHAR(191) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY warehouse_photo_receipt(workspaceId,receiptId,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS warehouse_notifications (
 id VARCHAR(80) PRIMARY KEY,
 workspaceId VARCHAR(80) NOT NULL,
 eventId VARCHAR(80) NOT NULL,
 recipientId VARCHAR(191) NOT NULL,
 recipientKind VARCHAR(24) NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 providerId VARCHAR(255) NULL,
 errorCode VARCHAR(80) NULL,
 availableAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 claimedAt DATETIME(3) NULL,
 sentAt DATETIME(3) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY warehouse_notice_recipient(eventId,recipientId,recipientKind),
 KEY warehouse_notice_queue(status,availableAt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS warehouse_invoice_links (
 invoiceId VARCHAR(191) PRIMARY KEY,
 workspaceId VARCHAR(80) NOT NULL,
 dispatchId VARCHAR(80) NOT NULL,
 quoteId VARCHAR(80) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY warehouse_quote_invoice(quoteId)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS warehouse_fee_settings (
 id INT PRIMARY KEY,
 revision INT UNSIGNED NOT NULL DEFAULT 0,
 consolidationRmb DECIMAL(18,4) NULL,
 checkingRmb DECIMAL(18,4) NULL,
 forwardingRmb DECIMAL(18,4) NULL,
 updatedBy VARCHAR(191) NULL,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
INSERT IGNORE INTO warehouse_fee_settings(id) VALUES(1);
CREATE TABLE IF NOT EXISTS warehouse_intake (
 id VARCHAR(80) PRIMARY KEY,
 pidOrder VARCHAR(191) NULL,
 pidShippingOnly VARCHAR(191) NULL,
 preference VARCHAR(24) NOT NULL,
 note TEXT NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY warehouse_intake_order(pidOrder),
 UNIQUE KEY warehouse_intake_shipping(pidShippingOnly),
 CONSTRAINT warehouse_intake_order_fk FOREIGN KEY(pidOrder) REFERENCES orders(pidOrder) ON DELETE CASCADE,
 CONSTRAINT warehouse_intake_shipping_fk FOREIGN KEY(pidShippingOnly) REFERENCES shipping_only(pidShippingOnly) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE shop_phone_devices (
 id VARCHAR(80) NOT NULL PRIMARY KEY,
 saleId VARCHAR(191) NOT NULL,
 unitIndex INT NOT NULL,
 imeiCount INT NOT NULL,
 revision INT NOT NULL DEFAULT 1,
 updatedBy VARCHAR(191) NOT NULL,
 updatedAt DATETIME(3) NOT NULL,
 UNIQUE KEY shop_phone_unit (saleId,unitIndex)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_phone_imeis (
 imei CHAR(15) NOT NULL PRIMARY KEY,
 deviceId VARCHAR(80) NOT NULL,
 slot INT NOT NULL,
 UNIQUE KEY shop_phone_slot (deviceId,slot),
 CONSTRAINT shop_phone_imei_device FOREIGN KEY (deviceId) REFERENCES shop_phone_devices(id) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_phone_device_events (
 id VARCHAR(80) NOT NULL PRIMARY KEY,
 saleId VARCHAR(191) NOT NULL,
 actorId VARCHAR(191) NOT NULL,
 beforeData JSON NOT NULL,
 afterData JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL,
 KEY shop_phone_events (saleId,createdAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_order_receipts (
 id VARCHAR(80) NOT NULL PRIMARY KEY,
 orderKey VARCHAR(191) NOT NULL,
 customerId VARCHAR(191) NOT NULL,
 payload JSON NOT NULL,
 emailRequestedAt DATETIME(3) NULL,
 emailSentAt DATETIME(3) NULL,
 emailLeaseUntil DATETIME(3) NULL,
 emailAttempts INT NOT NULL DEFAULT 0,
 emailNextAttemptAt DATETIME(3) NULL,
 createdAt DATETIME(3) NOT NULL,
 UNIQUE KEY shop_receipt_order (orderKey),
 KEY shop_receipt_customer (customerId,createdAt),
 KEY shop_receipt_email (emailSentAt,emailRequestedAt,emailNextAttemptAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_receipt_activation (
 id INT NOT NULL PRIMARY KEY,
 activatedAt DATETIME(3) NOT NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO shop_receipt_activation(id,activatedAt) VALUES(1,NOW(3));

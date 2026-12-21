CREATE TABLE shop_fez_jobs (
 id VARCHAR(36) PRIMARY KEY, orderId VARCHAR(191) NOT NULL, activeKey VARCHAR(191) NULL UNIQUE,
 requestKey VARCHAR(100) NOT NULL, requestHash CHAR(64) NOT NULL, orderHash CHAR(64) NOT NULL,
 reference VARCHAR(100) NOT NULL UNIQUE, status VARCHAR(24) NOT NULL, input JSON NOT NULL, payload JSON NULL,
 accountKey CHAR(64) NULL, quoteTotalMinor BIGINT NULL, quoteExpiresAt DATETIME(3) NULL,
 authorizedTotalMinor BIGINT NULL, authorizedBy VARCHAR(191) NULL, authorizedAt DATETIME(3) NULL,
 createdBy VARCHAR(191) NOT NULL, trackingId VARCHAR(160) NULL UNIQUE, providerStatus VARCHAR(80) NULL,
 attemptedAt DATETIME(3) NULL, attempts INT NOT NULL DEFAULT 0,
 availableAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), leaseUntil DATETIME(3) NULL,
 lastError VARCHAR(100) NULL, lastCheckedAt DATETIME(3) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY shop_fez_request(orderId,requestKey), KEY shop_fez_due(status,availableAt), KEY shop_fez_order(orderId,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_fez_events (
 id VARCHAR(36) PRIMARY KEY, jobId VARCHAR(36) NOT NULL, actorId VARCHAR(191) NOT NULL,
 kind VARCHAR(40) NOT NULL, body VARCHAR(700) NOT NULL, createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY shop_fez_event_job(jobId,createdAt),
 CONSTRAINT shop_fez_event_request FOREIGN KEY(jobId) REFERENCES shop_fez_jobs(id) ON DELETE RESTRICT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE shop_fez_control (id INT PRIMARY KEY, leaseToken VARCHAR(36) NULL, leaseUntil DATETIME(3) NULL) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO shop_fez_control(id) VALUES(1);

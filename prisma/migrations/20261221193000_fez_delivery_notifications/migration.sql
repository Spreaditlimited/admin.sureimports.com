ALTER TABLE shop_fez_jobs ADD COLUMN notificationEmail VARCHAR(254) NULL;
CREATE TABLE shop_fez_notifications (
 id VARCHAR(36) PRIMARY KEY, noticeOrder BIGINT NOT NULL AUTO_INCREMENT, jobId VARCHAR(36) NOT NULL, eventKey VARCHAR(100) NOT NULL,
 kind VARCHAR(20) NOT NULL, carrierStatus VARCHAR(24) NOT NULL,
 recipientEmail VARCHAR(254) NULL, recipientName VARCHAR(200) NOT NULL, trackingId VARCHAR(160) NOT NULL,
 status VARCHAR(24) NOT NULL, attempts INT NOT NULL DEFAULT 0,
 availableAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 leaseToken VARCHAR(36) NULL, leaseUntil DATETIME(3) NULL,
 sentAt DATETIME(3) NULL, lastError VARCHAR(100) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY shop_fez_notice_sequence(noticeOrder), UNIQUE KEY shop_fez_notice_event(jobId,eventKey), KEY shop_fez_notice_due(status,availableAt), KEY shop_fez_notice_job(jobId,noticeOrder),
 CONSTRAINT shop_fez_notice_request FOREIGN KEY(jobId) REFERENCES shop_fez_jobs(id) ON DELETE RESTRICT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

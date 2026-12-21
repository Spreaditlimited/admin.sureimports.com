CREATE TABLE admin_activity_requests (
 id VARCHAR(80) NOT NULL PRIMARY KEY,
 actorId VARCHAR(191) NOT NULL,
 actorName VARCHAR(191) NOT NULL,
 actorEmail VARCHAR(191) NOT NULL,
 module VARCHAR(32) NOT NULL,
 action VARCHAR(240) NOT NULL,
 route VARCHAR(300) NOT NULL,
 method VARCHAR(8) NOT NULL,
 targetId VARCHAR(191) NULL,
 details JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY admin_activity_date (createdAt,id),
 KEY admin_activity_actor (actorId,createdAt),
 KEY admin_activity_module (module,createdAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE admin_activity_results (
 requestId VARCHAR(80) NOT NULL PRIMARY KEY,
 outcome VARCHAR(24) NOT NULL,
 httpStatus INT NULL,
 details JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 CONSTRAINT admin_activity_result_request FOREIGN KEY(requestId) REFERENCES admin_activity_requests(id) ON DELETE RESTRICT ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE shop_phone_device_events ADD INDEX activity_imei_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE invoice_audit_logs ADD INDEX activity_invoice_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE warranty_events ADD INDEX activity_warranty_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE refund_events ADD INDEX activity_refund_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE vehicle_events ADD INDEX activity_vehicle_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE wholesale_carton_events ADD INDEX activity_wholesale_time (createdAt,id), ALGORITHM=INPLACE, LOCK=NONE;

CREATE TABLE fez_deliveries (
 id VARCHAR(36) PRIMARY KEY, reference VARCHAR(50) NOT NULL UNIQUE,
 relatedReference VARCHAR(191) NULL, createdBy VARCHAR(191) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY fez_delivery_date(createdAt,id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

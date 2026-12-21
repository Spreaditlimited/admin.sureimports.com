ALTER TABLE fez_deliveries ADD COLUMN sourceType VARCHAR(20) NULL, ADD COLUMN sourceId VARCHAR(191) NULL, ADD UNIQUE KEY fez_delivery_source(sourceType,sourceId);

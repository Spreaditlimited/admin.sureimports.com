CREATE TABLE IF NOT EXISTS procurement_buying_settings (
  id INT NOT NULL PRIMARY KEY,
  maxActiveOrders INT NOT NULL DEFAULT 5,
  revision INT NOT NULL DEFAULT 0,
  updatedBy VARCHAR(191) NULL,
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO procurement_buying_settings (id,maxActiveOrders,revision) VALUES (1,5,0);

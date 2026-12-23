-- Optional product snapshots preserve ordinary invoice items and historical invoices.
ALTER TABLE invoice_items
  ADD COLUMN shopProductId VARCHAR(191) NULL,
  ADD COLUMN shopSnapshot JSON NULL,
  ADD COLUMN shopSaleId VARCHAR(191) NULL,
  ADD UNIQUE INDEX invoice_items_shopSaleId_key (shopSaleId),
  ADD INDEX invoice_items_shopProductId_idx (shopProductId);

-- Separate fulfilment metadata from the invoice's single payment ledger.
CREATE TABLE invoice_shop_orders (
  pidInvoice VARCHAR(191) NOT NULL PRIMARY KEY,
  pidUser VARCHAR(191) NOT NULL,
  customerName VARCHAR(191) NULL,
  email VARCHAR(191) NULL,
  whatsappNumber VARCHAR(32) NULL,
  shippingAddress TEXT NULL,
  trackingNumber VARCHAR(191) NULL,
  trackingCompany VARCHAR(191) NULL,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX invoice_shop_orders_user_idx (pidUser)
);

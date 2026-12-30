CREATE TABLE group_buy_settings (
 id INT NOT NULL PRIMARY KEY,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 minimumParticipationMinor BIGINT NOT NULL DEFAULT 0,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO group_buy_settings(id) VALUES(1);
CREATE TABLE group_buy_suggestions (
 id CHAR(36) PRIMARY KEY, pidUser VARCHAR(191) NOT NULL,
 title VARCHAR(120) NOT NULL, productUrl VARCHAR(1000) NOT NULL,
 description VARCHAR(1200) NOT NULL, imageUrl VARCHAR(1000) NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'PENDING', adminNote VARCHAR(500) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX group_buy_board(status,createdAt), INDEX group_buy_suggestor(pidUser,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE group_buy_support (
 suggestionId CHAR(36) NOT NULL, pidUser VARCHAR(191) NOT NULL, quantity INT NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(suggestionId,pidUser), INDEX group_buy_support_user(pidUser),
 FOREIGN KEY(suggestionId) REFERENCES group_buy_suggestions(id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE group_buy_campaigns (
 id CHAR(36) PRIMARY KEY, slug VARCHAR(140) NOT NULL UNIQUE,
 suggestionId CHAR(36) NULL, title VARCHAR(120) NOT NULL, summary VARCHAR(300) NOT NULL,
 description TEXT NOT NULL, imageUrl VARCHAR(1000) NOT NULL,
 specifications TEXT NOT NULL, variants JSON NOT NULL,
 unitPriceMinor BIGINT NOT NULL, minimumQuantity INT NOT NULL,
 maximumQuantity INT NOT NULL, minimumPerOrder INT NOT NULL DEFAULT 50,
 quantityStep INT NOT NULL DEFAULT 50, maximumParticipants INT NULL,
 closesAt DATETIME(3) NOT NULL, quoteValidUntil DATETIME(3) NOT NULL,
 arrivalFrom DATE NOT NULL, arrivalTo DATE NOT NULL, shippingMethod VARCHAR(8) NOT NULL,
 visibility VARCHAR(12) NOT NULL DEFAULT 'PUBLIC',
 supplierUrl VARCHAR(1000) NOT NULL, costingNotes TEXT NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'DRAFT', revision INT NOT NULL DEFAULT 0,
 assignedAdminId VARCHAR(191) NULL, warehouseQuantity INT NULL,
 shipmentReference VARCHAR(191) NULL, issueNote VARCHAR(1000) NULL,
 createdBy VARCHAR(191) NOT NULL, publishedAt DATETIME(3) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX group_buy_campaign_close(status,closesAt), INDEX group_buy_campaign_idea(suggestionId,visibility,publishedAt,createdAt), INDEX group_buy_campaign_list(visibility,status,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE group_buy_purchases (
 id CHAR(36) PRIMARY KEY, campaignId CHAR(36) NOT NULL, pidUser VARCHAR(191) NOT NULL,
 reference VARCHAR(64) NOT NULL UNIQUE, requestKey VARCHAR(80) NOT NULL,
 quantity INT NOT NULL, variant VARCHAR(100) NOT NULL,
 unitPriceMinor BIGINT NOT NULL, amountMinor BIGINT NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'RESERVED',
 expiresAt DATETIME(3) NOT NULL, paidAt DATETIME(3) NULL,
 authorizationUrl VARCHAR(1000) NULL, initializationStartedAt DATETIME(3) NULL, lastVerifiedAt DATETIME(3) NULL,
 refundId VARCHAR(80) NULL, fulfilmentNote VARCHAR(500) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY group_buy_request(pidUser,requestKey),
 INDEX group_buy_user(pidUser,createdAt), INDEX group_buy_payment_recovery(status,lastVerifiedAt,createdAt), INDEX group_buy_campaign_orders(campaignId,status,expiresAt),
 FOREIGN KEY(campaignId) REFERENCES group_buy_campaigns(id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE group_buy_events (
 id CHAR(36) PRIMARY KEY, campaignId CHAR(36) NULL, purchaseId CHAR(36) NULL,
 actorId VARCHAR(191) NOT NULL, kind VARCHAR(40) NOT NULL, details JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX group_buy_events_campaign(campaignId,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE group_buy_outbox (
 id CHAR(36) PRIMARY KEY, pidUser VARCHAR(191) NOT NULL,
 campaignId CHAR(36) NOT NULL, purchaseId CHAR(36) NULL,
 eventKey VARCHAR(191) NOT NULL UNIQUE, kind VARCHAR(24) NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'PENDING', attempts INT NOT NULL DEFAULT 0,
 leaseUntil DATETIME(3) NULL, lastError VARCHAR(191) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX group_buy_outbox_campaign(campaignId,status), INDEX group_buy_outbox_queue(status,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

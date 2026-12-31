-- Additive management-finance records. No changes to customer payments or balances.
CREATE TABLE finance_control (
 id INT PRIMARY KEY, revision INT NOT NULL DEFAULT 0,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO finance_control(id) VALUES(1);
CREATE TABLE finance_records (
 id CHAR(36) PRIMARY KEY, kind VARCHAR(20) NOT NULL, status VARCHAR(20) NOT NULL,
 category VARCHAR(30) NOT NULL, referenceKey VARCHAR(191) NOT NULL,
 title VARCHAR(191) NOT NULL, effectiveAt DATETIME(3) NOT NULL,
 parentId CHAR(36) NULL, caseId CHAR(36) NULL,
 quantity DECIMAL(20,6) NULL, amountNgn DECIMAL(20,2) NULL,
 data JSON NOT NULL, revision INT NOT NULL DEFAULT 0,
 recordedBy VARCHAR(191) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY finance_source(kind,referenceKey),
 INDEX finance_kind_date(kind,effectiveAt), INDEX finance_parent(parentId,status),
 INDEX finance_case(caseId,status), INDEX finance_status_date(status,effectiveAt),
 CONSTRAINT finance_parent_fk FOREIGN KEY(parentId) REFERENCES finance_records(id) ON DELETE RESTRICT,
 CONSTRAINT finance_case_fk FOREIGN KEY(caseId) REFERENCES finance_records(id) ON DELETE RESTRICT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE finance_journal (
 id CHAR(36) PRIMARY KEY, recordId CHAR(36) NOT NULL, reversalOf CHAR(36) NULL,
 category VARCHAR(30) NOT NULL, occurredAt DATETIME(3) NOT NULL,
 productNgn DECIMAL(20,2) NOT NULL DEFAULT 0, exchangeNgn DECIMAL(20,2) NOT NULL DEFAULT 0,
 feeNgn DECIMAL(20,2) NOT NULL DEFAULT 0, domesticNgn DECIMAL(20,2) NOT NULL DEFAULT 0,
 shippingNgn DECIMAL(20,2) NOT NULL DEFAULT 0, otherNgn DECIMAL(20,2) NOT NULL DEFAULT 0,
 overheadNgn DECIMAL(20,2) NOT NULL DEFAULT 0,
 netSalesNgn DECIMAL(20,2) NOT NULL DEFAULT 0, contributionNgn DECIMAL(20,2) NOT NULL DEFAULT 0,
 evidence VARCHAR(2000) NOT NULL, recordedBy VARCHAR(191) NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY finance_journal_record(recordId), UNIQUE KEY finance_journal_reversal(reversalOf),
 INDEX finance_journal_period(occurredAt,category),
 CONSTRAINT finance_journal_record_fk FOREIGN KEY(recordId) REFERENCES finance_records(id) ON DELETE RESTRICT,
 CONSTRAINT finance_journal_reversal_fk FOREIGN KEY(reversalOf) REFERENCES finance_journal(id) ON DELETE RESTRICT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE finance_events (
 id CHAR(36) PRIMARY KEY, requestKey CHAR(36) NOT NULL UNIQUE,
 recordId CHAR(36) NULL, action VARCHAR(30) NOT NULL,
 actorId VARCHAR(191) NOT NULL, details JSON NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX finance_event_record(recordId,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE finance_periods (
 month CHAR(7) PRIMARY KEY, status VARCHAR(12) NOT NULL,
 closedBy VARCHAR(191) NOT NULL, reason VARCHAR(2000) NOT NULL,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE finance_configuration (
 id INT PRIMARY KEY, data JSON NOT NULL, revision INT NOT NULL DEFAULT 0,
 updatedBy VARCHAR(191) NULL, updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO finance_configuration(id,data) VALUES(1,JSON_OBJECT('phoneMarkupRmb','500','phoneDeliveryRmb','150','laptopMarkupRmb','750','laptopDeliveryRmb','200','monthlyRegistrations',5000,'monthlyOrdersLow',500,'monthlyOrdersHigh',1000));
CREATE TABLE finance_sale_links (
 sourceKey VARCHAR(240) PRIMARY KEY, caseId CHAR(36) NOT NULL,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY finance_case_source(caseId),
 CONSTRAINT finance_sale_case_fk FOREIGN KEY(caseId) REFERENCES finance_records(id) ON DELETE RESTRICT
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

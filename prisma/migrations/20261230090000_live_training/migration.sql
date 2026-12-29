CREATE TABLE IF NOT EXISTS training_programmes (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  zoomMeetingId VARCHAR(40) NULL,
  zoomJoinUrl VARCHAR(1000) NULL,
  zoomVerifiedAt DATETIME(3) NULL,
  zoomProvisionStatus VARCHAR(20) NOT NULL DEFAULT 'IDLE',
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT IGNORE INTO training_programmes (id) VALUES ('china-import-training');
CREATE TABLE IF NOT EXISTS training_sessions (
  startsAt DATETIME(3) NOT NULL PRIMARY KEY,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS training_registrations (
  id CHAR(36) NOT NULL PRIMARY KEY,
  programmeId VARCHAR(80) NOT NULL,
  pidUser VARCHAR(191) NOT NULL,
  email VARCHAR(254) NOT NULL,
  fullName VARCHAR(80) NOT NULL,
  whatsapp VARCHAR(16) NOT NULL,
  startsAt DATETIME(3) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'REGISTERED',
  setupAccount BOOLEAN NOT NULL DEFAULT FALSE,
  consentVersion VARCHAR(30) NOT NULL,
  consentAt DATETIME(3) NOT NULL,
  remindersStoppedAt DATETIME(3) NULL,
  joinedAt DATETIME(3) NULL,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY training_email_once(programmeId,email),
  UNIQUE KEY training_account_once(programmeId,pidUser),
  KEY training_session(startsAt,status),
  CONSTRAINT training_programme_fk FOREIGN KEY(programmeId) REFERENCES training_programmes(id),
  CONSTRAINT training_session_fk FOREIGN KEY(startsAt) REFERENCES training_sessions(startsAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS training_outbox (
  id CHAR(36) NOT NULL PRIMARY KEY,
  registrationId CHAR(36) NOT NULL,
  kind VARCHAR(30) NOT NULL,
  channel VARCHAR(15) NOT NULL DEFAULT 'EMAIL',
  dueAt DATETIME(3) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  attempts INT NOT NULL DEFAULT 0,
  leaseToken CHAR(36) NULL,
  leaseUntil DATETIME(3) NULL,
  providerId VARCHAR(191) NULL,
  lastError VARCHAR(100) NULL,
  sentAt DATETIME(3) NULL,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY training_notice_once(registrationId,kind,channel),
  KEY training_due(status,dueAt),
  KEY training_lease(status,leaseUntil),
  CONSTRAINT training_registration_fk FOREIGN KEY(registrationId) REFERENCES training_registrations(id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

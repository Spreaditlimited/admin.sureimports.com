CREATE TABLE admin_payout_security (
  id INT NOT NULL PRIMARY KEY,
  passcodeHash VARCHAR(100) NULL,
  version INT NOT NULL DEFAULT 0,
  updatedBy VARCHAR(191) NULL,
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE admin_payout_security_admin (
  pidAdmin VARCHAR(191) NOT NULL PRIMARY KEY,
  challengeJson TEXT NULL,
  resetWindowAt DATETIME(3) NULL,
  resetSends INT NOT NULL DEFAULT 0,
  resetLastSentAt DATETIME(3) NULL,
  approvalWindowAt DATETIME(3) NULL,
  approvalFailures INT NOT NULL DEFAULT 0,
  lockedUntil DATETIME(3) NULL
);
CREATE TABLE admin_payout_security_events (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  pidAdmin VARCHAR(191) NOT NULL,
  action VARCHAR(40) NOT NULL,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX payout_security_actor (pidAdmin,createdAt)
);

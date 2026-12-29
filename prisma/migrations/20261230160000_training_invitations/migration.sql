-- Additive only. Existing registrations and commercial attribution are preserved.
ALTER TABLE training_registrations ADD COLUMN confirmedAt DATETIME(3) NULL,
 ADD COLUMN emailIdentityKey CHAR(64) NULL,
 ADD INDEX training_duplicate_phone(programmeId,whatsapp),
 ADD INDEX training_duplicate_email(programmeId,emailIdentityKey);
UPDATE training_registrations SET emailIdentityKey=SHA2(CONCAT(
 CASE WHEN LOWER(SUBSTRING_INDEX(email,'@',-1)) IN ('gmail.com','googlemail.com')
 THEN REPLACE(SUBSTRING_INDEX(SUBSTRING_INDEX(LOWER(email),'@',1),'+',1),'.','')
 ELSE SUBSTRING_INDEX(SUBSTRING_INDEX(LOWER(email),'@',1),'+',1) END,
 '@',CASE WHEN LOWER(SUBSTRING_INDEX(email,'@',-1)) IN ('gmail.com','googlemail.com') THEN 'gmail.com' ELSE LOWER(SUBSTRING_INDEX(email,'@',-1)) END),256);
CREATE TABLE training_invite_settings (
 programmeId VARCHAR(80) NOT NULL PRIMARY KEY,
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO training_invite_settings(programmeId) VALUES('china-import-training');
CREATE TABLE training_invite_profiles (
 registrationId CHAR(36) NOT NULL PRIMARY KEY,
 code CHAR(24) NOT NULL UNIQUE,
 publicRecognition BOOLEAN NOT NULL DEFAULT FALSE,
 publicName VARCHAR(80) NOT NULL,
 hidden BOOLEAN NOT NULL DEFAULT FALSE,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(registrationId) REFERENCES training_registrations(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE training_referrals (
 referredId CHAR(36) NOT NULL PRIMARY KEY,
 referrerId CHAR(36) NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
 reason VARCHAR(200) NULL,
 confirmedAt DATETIME(3) NULL,
 reviewedAt DATETIME(3) NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(referredId) REFERENCES training_registrations(id) ON DELETE CASCADE,
 FOREIGN KEY(referrerId) REFERENCES training_invite_profiles(registrationId) ON DELETE CASCADE,
 INDEX training_referral_totals(referrerId,status),
 INDEX training_referral_review(status,createdAt)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE training_rewards (
 registrationId CHAR(36) NOT NULL PRIMARY KEY,
 pidUser VARCHAR(191) NOT NULL UNIQUE,
 code VARCHAR(32) NOT NULL UNIQUE,
 status VARCHAR(16) NOT NULL DEFAULT 'AVAILABLE',
 pidOrder VARCHAR(191) NULL UNIQUE,
 earnedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 appliedAt DATETIME(3) NULL,
 usedAt DATETIME(3) NULL,
 FOREIGN KEY(registrationId) REFERENCES training_registrations(id) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Reporting indexes for the owner-approved 18 December 2026 release.
-- Inspect INFORMATION_SCHEMA.STATISTICS first; skip any equivalent index prefix.
-- These additive indexes were applied and verified online before the Git release.
-- Never run schema-wide db push against production for this change.
ALTER TABLE `payments` ADD INDEX `payments_createdAt_idx` (`createdAt`), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE `payments` ADD INDEX `payments_txID_idx` (`txID`), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE `payment_ledger_entries` ADD INDEX `payment_ledger_entries_sourceSystem_occurredAt_idx` (`sourceSystem`,`occurredAt`), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE `invoice_payment_claims` ADD INDEX `invoice_payment_claims_status_claimedAt_idx` (`status`,`claimedAt`), ALGORITHM=INPLACE, LOCK=NONE;

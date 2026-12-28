-- Additive only. Existing orders retain NULL: no optional extras requested.
ALTER TABLE `vehicle_orders` ADD COLUMN `selectedOptions` JSON NULL;

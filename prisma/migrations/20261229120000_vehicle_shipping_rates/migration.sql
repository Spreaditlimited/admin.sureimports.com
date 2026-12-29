-- Vehicle estimates have their own shipping rates; procurement rates are unchanged.
-- Nullable columns allow this additive schema change before the pricing activation.
ALTER TABLE `exchange_rate`
  ADD COLUMN `vehicleElectricSeaRateNgnPerCbm` DECIMAL(18,2) NULL,
  ADD COLUMN `vehicleConventionalSeaRateNgnPerCbm` DECIMAL(18,2) NULL,
  ALTER COLUMN `vehicleMarkupPercent` SET DEFAULT 10;

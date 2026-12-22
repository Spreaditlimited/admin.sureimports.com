-- Support delivery draft reuse, parcel duplicate checks and per-admin quote cooldowns.
CREATE INDEX `fez_delivery_creator` ON `fez_deliveries` (`createdBy`, `createdAt`);
CREATE INDEX `shop_fez_creator_parcel` ON `shop_fez_jobs` (`createdBy`, `requestHash`);
CREATE INDEX `shop_fez_event_actor` ON `shop_fez_events` (`actorId`, `createdAt`);

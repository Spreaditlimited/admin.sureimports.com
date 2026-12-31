-- An unquoted campaign records unknowns as NULL, never fabricated prices or dates.
ALTER TABLE group_buy_campaigns
 MODIFY unitPriceMinor BIGINT NULL,
 MODIFY closesAt DATETIME(3) NULL,
 MODIFY quoteValidUntil DATETIME(3) NULL,
 MODIFY arrivalFrom DATE NULL,
 MODIFY arrivalTo DATE NULL,
 MODIFY shippingMethod VARCHAR(8) NULL;

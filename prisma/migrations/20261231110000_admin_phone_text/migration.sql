-- Preserve existing numbers while allowing country codes and international phone lengths.
ALTER TABLE `admin` MODIFY COLUMN `userPhone` VARCHAR(32) NULL;

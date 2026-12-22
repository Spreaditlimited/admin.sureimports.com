-- All writers (admin, SEO review, image updates and approved scripts) share this revision.
CREATE TABLE `blog_listing_revision` (
  `id` INT NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
);
INSERT INTO `blog_listing_revision` (`id`,`revision`) VALUES (1,1);
CREATE INDEX `blog_publication_listing` ON `blog` (`blogPublished`,`xStaus`,`createdAt`,`id`);
CREATE TRIGGER `blog_listing_insert` AFTER INSERT ON `blog`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_listing_update` AFTER UPDATE ON `blog`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_listing_delete` AFTER DELETE ON `blog`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_publisher_listing_insert` AFTER INSERT ON `blog_publisher`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_publisher_listing_update` AFTER UPDATE ON `blog_publisher`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_publisher_listing_delete` AFTER DELETE ON `blog_publisher`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_category_listing_insert` AFTER INSERT ON `blog_category`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_category_listing_update` AFTER UPDATE ON `blog_category`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;
CREATE TRIGGER `blog_category_listing_delete` AFTER DELETE ON `blog_category`
FOR EACH ROW UPDATE `blog_listing_revision`
SET `revision`=`revision`+1,`updatedAt`=CURRENT_TIMESTAMP(3) WHERE `id`=1;

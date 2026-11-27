CREATE TABLE `campaign_pickup_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`campaign_id` integer NOT NULL,
	`image_key` text NOT NULL,
	`caption` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `campaign_pickup_photos_campaign_idx` ON `campaign_pickup_photos` (`campaign_id`,`sort_order`);--> statement-breakpoint
ALTER TABLE `order_items` ADD `product_kind` text DEFAULT 'merch' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `discount_amount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `kind` text DEFAULT 'merch' NOT NULL;
CREATE TABLE `restock_batches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`campaign_id` integer NOT NULL,
	`batch_number` integer NOT NULL,
	`note` text,
	`actor` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `restock_batches_campaign_idx` ON `restock_batches` (`campaign_id`,`batch_number`);--> statement-breakpoint
CREATE TABLE `restock_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`quantity` integer NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `restock_batches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `restock_items_batch_idx` ON `restock_items` (`batch_id`);--> statement-breakpoint
CREATE INDEX `restock_items_product_idx` ON `restock_items` (`product_id`);
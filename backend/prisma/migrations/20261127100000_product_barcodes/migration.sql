-- Barcodes for packing checks: one per product and per sub-product (variant).
-- Existing rows are filled in by the server on start (assignMissingBarcodes).
ALTER TABLE `products` ADD COLUMN `barcode` VARCHAR(64) NULL;
CREATE UNIQUE INDEX `products_barcode_key` ON `products`(`barcode`);

ALTER TABLE `sub_products` ADD COLUMN `barcode` VARCHAR(64) NULL;
CREATE UNIQUE INDEX `sub_products_barcode_key` ON `sub_products`(`barcode`);

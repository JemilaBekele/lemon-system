-- Every batch gets its own barcode, printed on its labels and scanned when
-- packing. Existing batches get theirs when the backend starts.

-- AlterTable
ALTER TABLE `product_batches` ADD COLUMN `barcode` VARCHAR(64) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `product_batches_barcode_key` ON `product_batches`(`barcode`);

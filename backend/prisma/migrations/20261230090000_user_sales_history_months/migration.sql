-- How many months back a user may see their own sales

-- AlterTable
ALTER TABLE `users` ADD COLUMN `salesHistoryMonths` INTEGER NOT NULL DEFAULT 4;

-- Purchase category: imported or bought locally. Existing purchases stay
-- empty ("Not set").

-- AlterTable
ALTER TABLE `purchases` ADD COLUMN `category` ENUM('IMPORT', 'LOCAL') NULL;

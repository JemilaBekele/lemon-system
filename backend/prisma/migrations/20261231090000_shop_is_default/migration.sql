-- The shop that is preselected when selling

-- AlterTable
ALTER TABLE `shops` ADD COLUMN `isDefault` BOOLEAN NOT NULL DEFAULT false;

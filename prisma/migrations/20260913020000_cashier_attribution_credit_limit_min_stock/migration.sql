-- DropIndex
DROP INDEX `Customer_email_key` ON `Customer`;

-- AlterTable
ALTER TABLE `Customer` ADD COLUMN `creditLimit` DOUBLE NULL;

-- AlterTable
ALTER TABLE `Payment` ADD COLUMN `cashierId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Product` ADD COLUMN `minStock` DOUBLE NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `Sale` ADD COLUMN `cashierId` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Customer_email_userId_key` ON `Customer`(`email`, `userId`);

-- CreateIndex
CREATE INDEX `Payment_cashierId_idx` ON `Payment`(`cashierId`);

-- CreateIndex
CREATE INDEX `Sale_cashierId_idx` ON `Sale`(`cashierId`);

-- AddForeignKey
ALTER TABLE `Payment` ADD CONSTRAINT `Payment_cashierId_fkey` FOREIGN KEY (`cashierId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Sale` ADD CONSTRAINT `Sale_cashierId_fkey` FOREIGN KEY (`cashierId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


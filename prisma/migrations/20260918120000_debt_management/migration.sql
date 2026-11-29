-- AlterTable
ALTER TABLE `Customer` ADD COLUMN `lastRemindedAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `Payment` ADD COLUMN `kind` ENUM('PAYMENT', 'WRITE_OFF') NOT NULL DEFAULT 'PAYMENT',
    ADD COLUMN `voidReason` VARCHAR(191) NULL,
    ADD COLUMN `voidedAt` DATETIME(3) NULL,
    ADD COLUMN `voidedById` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Sale` ADD COLUMN `dueDate` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `Payment_voidedById_idx` ON `Payment`(`voidedById`);

-- AddForeignKey
ALTER TABLE `Payment` ADD CONSTRAINT `Payment_voidedById_fkey` FOREIGN KEY (`voidedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


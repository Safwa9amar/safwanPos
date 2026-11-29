-- AlterTable
ALTER TABLE `RepairJob` ADD COLUMN `accessories` VARCHAR(191) NULL,
    ADD COLUMN `collectedAt` DATETIME(3) NULL,
    ADD COLUMN `creditAmount` DOUBLE NOT NULL DEFAULT 0,
    ADD COLUMN `customerId` VARCHAR(191) NULL,
    ADD COLUMN `deviceCondition` TEXT NULL,
    ADD COLUMN `discount` DOUBLE NOT NULL DEFAULT 0,
    ADD COLUMN `dueDate` DATETIME(3) NULL,
    ADD COLUMN `laborCost` DOUBLE NOT NULL DEFAULT 0,
    ADD COLUMN `notifiedAt` DATETIME(3) NULL,
    ADD COLUMN `passcode` VARCHAR(191) NULL,
    ADD COLUMN `readyAt` DATETIME(3) NULL,
    ADD COLUMN `ticketNumber` INTEGER NULL,
    ADD COLUMN `warrantyDays` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `warrantyOfId` VARCHAR(191) NULL;

-- Number existing jobs 1, 2, 3... per shop in the order they were created.
-- Written as a self-join rather than ROW_NUMBER() so it also runs on MySQL 5.7.
UPDATE `RepairJob` r
JOIN (
    SELECT a.`id`, COUNT(*) AS n
    FROM `RepairJob` a
    JOIN `RepairJob` b
      ON b.`userId` = a.`userId`
     AND (b.`createdAt` < a.`createdAt` OR (b.`createdAt` = a.`createdAt` AND b.`id` <= a.`id`))
    GROUP BY a.`id`
) numbered ON numbered.`id` = r.`id`
SET r.`ticketNumber` = numbered.n;

ALTER TABLE `RepairJob` MODIFY `ticketNumber` INTEGER NOT NULL;

-- Old statuses onto the new workflow.
UPDATE `RepairJob` SET `status` = 'RECEIVED' WHERE `status` = 'PENDING';
UPDATE `RepairJob` SET `status` = 'IN_REPAIR' WHERE `status` = 'IN_PROGRESS';
UPDATE `RepairJob` SET `status` = 'READY', `readyAt` = `updatedAt` WHERE `status` = 'COMPLETED';
UPDATE `RepairJob` SET `collectedAt` = `updatedAt` WHERE `status` = 'COLLECTED';

-- CreateTable
CREATE TABLE `RepairStatusEvent` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `note` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `byId` VARCHAR(191) NULL,

    INDEX `RepairStatusEvent_jobId_idx`(`jobId`),
    INDEX `RepairStatusEvent_byId_idx`(`byId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RepairPart` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `quantity` DOUBLE NOT NULL,
    `unitCost` DOUBLE NOT NULL,
    `unitPrice` DOUBLE NOT NULL,
    `productId` VARCHAR(191) NULL,
    `purchaseItemId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `RepairPart_purchaseItemId_key`(`purchaseItemId`),
    INDEX `RepairPart_jobId_idx`(`jobId`),
    INDEX `RepairPart_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RepairPayment` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `kind` ENUM('DEPOSIT', 'PAYMENT', 'REFUND') NOT NULL,
    `amount` DOUBLE NOT NULL,
    `method` ENUM('CASH', 'CARD', 'CREDIT') NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `userId` VARCHAR(191) NOT NULL,
    `cashierId` VARCHAR(191) NULL,

    INDEX `RepairPayment_jobId_idx`(`jobId`),
    INDEX `RepairPayment_userId_idx`(`userId`),
    INDEX `RepairPayment_cashierId_idx`(`cashierId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartPurchase` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `supplierId` VARCHAR(191) NOT NULL,
    `receiptNumber` VARCHAR(191) NULL,
    `purchaseDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `totalAmount` DOUBLE NOT NULL,
    `amountPaid` DOUBLE NOT NULL,
    `notes` VARCHAR(191) NULL,
    `scanData` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdById` VARCHAR(191) NULL,

    INDEX `PartPurchase_userId_idx`(`userId`),
    INDEX `PartPurchase_supplierId_idx`(`supplierId`),
    INDEX `PartPurchase_createdById_idx`(`createdById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartPurchaseItem` (
    `id` VARCHAR(191) NOT NULL,
    `purchaseId` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NOT NULL,
    `quantity` DOUBLE NOT NULL,
    `unitCost` DOUBLE NOT NULL,

    INDEX `PartPurchaseItem_purchaseId_idx`(`purchaseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReceiptImage` (
    `id` VARCHAR(191) NOT NULL,
    `purchaseId` VARCHAR(191) NOT NULL,
    `mimeType` VARCHAR(191) NOT NULL,
    `data` LONGTEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ReceiptImage_purchaseId_key`(`purchaseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `RepairJob_customerId_idx` ON `RepairJob`(`customerId`);

-- CreateIndex
CREATE INDEX `RepairJob_warrantyOfId_idx` ON `RepairJob`(`warrantyOfId`);

-- CreateIndex
CREATE UNIQUE INDEX `RepairJob_userId_ticketNumber_key` ON `RepairJob`(`userId`, `ticketNumber`);

-- AddForeignKey
ALTER TABLE `RepairJob` ADD CONSTRAINT `RepairJob_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairJob` ADD CONSTRAINT `RepairJob_warrantyOfId_fkey` FOREIGN KEY (`warrantyOfId`) REFERENCES `RepairJob`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairStatusEvent` ADD CONSTRAINT `RepairStatusEvent_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `RepairJob`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairStatusEvent` ADD CONSTRAINT `RepairStatusEvent_byId_fkey` FOREIGN KEY (`byId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPart` ADD CONSTRAINT `RepairPart_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `RepairJob`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPart` ADD CONSTRAINT `RepairPart_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPart` ADD CONSTRAINT `RepairPart_purchaseItemId_fkey` FOREIGN KEY (`purchaseItemId`) REFERENCES `PartPurchaseItem`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPayment` ADD CONSTRAINT `RepairPayment_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `RepairJob`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPayment` ADD CONSTRAINT `RepairPayment_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RepairPayment` ADD CONSTRAINT `RepairPayment_cashierId_fkey` FOREIGN KEY (`cashierId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchaseItem` ADD CONSTRAINT `PartPurchaseItem_purchaseId_fkey` FOREIGN KEY (`purchaseId`) REFERENCES `PartPurchase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReceiptImage` ADD CONSTRAINT `ReceiptImage_purchaseId_fkey` FOREIGN KEY (`purchaseId`) REFERENCES `PartPurchase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


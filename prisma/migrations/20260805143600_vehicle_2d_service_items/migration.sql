-- ExtendAuditAction
ALTER TABLE `AuditLog`
MODIFY `action` ENUM(
    'LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'LOGOUT',
    'PASSWORD_CHANGED',
    'SUPER_ADMIN_BOOTSTRAPPED',
    'SESSION_REVOKED',
    'USER_CREATED',
    'USER_UPDATED',
    'USER_STATUS_CHANGED',
    'USER_PASSWORD_RESET',
    'VEHICLE_CREATED',
    'VEHICLE_UPDATED',
    'VEHICLE_STATUS_CHANGED',
    'VEHICLE_ACCESS_GRANTED',
    'VEHICLE_ACCESS_REVOKED',
    'ENERGY_RECORD_CREATED',
    'ENERGY_RECORD_CORRECTED',
    'SERVICE_RECORD_CREATED',
    'SERVICE_RECORD_CORRECTED',
    'SERVICE_ITEM_CREATED',
    'SERVICE_ITEM_CORRECTED'
) NOT NULL;

-- CreateTable
CREATE TABLE `ServiceItem` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ServiceItem_serviceRecordId_createdAt_idx`(`serviceRecordId`, `createdAt`),
    INDEX `ServiceItem_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServiceItemVersion` (
    `id` VARCHAR(30) NOT NULL,
    `serviceItemId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `category` ENUM('PART', 'CONSUMABLE') NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `unit` VARCHAR(20) NOT NULL,
    `totalCost` DECIMAL(12, 2) NULL,
    `source` ENUM('SERVICE_PROVIDER', 'SELF_PURCHASED', 'UNKNOWN') NOT NULL,
    `brand` VARCHAR(80) NULL,
    `modelNumber` VARCHAR(80) NULL,
    `partNumber` VARCHAR(80) NULL,
    `supplierName` VARCHAR(120) NULL,
    `purchaseUrl` VARCHAR(2048) NULL,
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `correctionReason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ServiceItemVersion_serviceItemId_versionNumber_key`(`serviceItemId`, `versionNumber`),
    INDEX `ServiceItemVersion_serviceItemId_createdAt_idx`(`serviceItemId`, `createdAt`),
    INDEX `ServiceItemVersion_category_createdAt_idx`(`category`, `createdAt`),
    INDEX `ServiceItemVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ServiceItem` ADD CONSTRAINT `ServiceItem_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceItem` ADD CONSTRAINT `ServiceItem_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceItemVersion` ADD CONSTRAINT `ServiceItemVersion_serviceItemId_fkey` FOREIGN KEY (`serviceItemId`) REFERENCES `ServiceItem`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceItemVersion` ADD CONSTRAINT `ServiceItemVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ImmutableTriggers
CREATE TRIGGER `ServiceItem_prevent_update`
BEFORE UPDATE ON `ServiceItem`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service items are immutable';

CREATE TRIGGER `ServiceItem_prevent_delete`
BEFORE DELETE ON `ServiceItem`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service items are immutable';

CREATE TRIGGER `ServiceItemVersion_prevent_update`
BEFORE UPDATE ON `ServiceItemVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service item versions are immutable';

CREATE TRIGGER `ServiceItemVersion_prevent_delete`
BEFORE DELETE ON `ServiceItemVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service item versions are immutable';

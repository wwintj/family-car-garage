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
    'SERVICE_RECORD_CORRECTED'
) NOT NULL;

-- CreateTable
CREATE TABLE `ServiceRecord` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ServiceRecord_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    INDEX `ServiceRecord_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServiceRecordVersion` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `type` ENUM('MAINTENANCE', 'REPAIR') NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `title` VARCHAR(120) NOT NULL,
    `totalCost` DECIMAL(12, 2) NOT NULL,
    `providerName` VARCHAR(120) NULL,
    `locationName` VARCHAR(160) NULL,
    `description` TEXT NULL,
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `correctionReason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ServiceRecordVersion_serviceRecordId_versionNumber_key`(`serviceRecordId`, `versionNumber`),
    INDEX `ServiceRecordVersion_serviceRecordId_createdAt_idx`(`serviceRecordId`, `createdAt`),
    INDEX `ServiceRecordVersion_type_occurredAt_idx`(`type`, `occurredAt`),
    INDEX `ServiceRecordVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ServiceRecord` ADD CONSTRAINT `ServiceRecord_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceRecord` ADD CONSTRAINT `ServiceRecord_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceRecordVersion` ADD CONSTRAINT `ServiceRecordVersion_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceRecordVersion` ADD CONSTRAINT `ServiceRecordVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ImmutableTriggers
CREATE TRIGGER `ServiceRecord_prevent_update`
BEFORE UPDATE ON `ServiceRecord`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service records are immutable';

CREATE TRIGGER `ServiceRecord_prevent_delete`
BEFORE DELETE ON `ServiceRecord`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service records are immutable';

CREATE TRIGGER `ServiceRecordVersion_prevent_update`
BEFORE UPDATE ON `ServiceRecordVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service record versions are immutable';

CREATE TRIGGER `ServiceRecordVersion_prevent_delete`
BEFORE DELETE ON `ServiceRecordVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service record versions are immutable';

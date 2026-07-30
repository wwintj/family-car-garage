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
    'ENERGY_RECORD_CORRECTED'
) NOT NULL;

-- CreateTable
CREATE TABLE `EnergyRecord` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `type` ENUM('FUEL', 'CHARGING') NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EnergyRecord_vehicleId_type_createdAt_idx`(`vehicleId`, `type`, `createdAt`),
    INDEX `EnergyRecord_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EnergyRecordVersion` (
    `id` VARCHAR(30) NOT NULL,
    `energyRecordId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    `odometerKm` DECIMAL(10, 1) NOT NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `totalCost` DECIMAL(12, 2) NOT NULL,
    `stationName` VARCHAR(120) NULL,
    `locationName` VARCHAR(160) NULL,
    `notes` TEXT NULL,
    `fuelGrade` VARCHAR(30) NULL,
    `isFullTank` BOOLEAN NULL,
    `chargingMode` ENUM('AC', 'DC') NULL,
    `startSoc` INTEGER NULL,
    `endSoc` INTEGER NULL,
    `durationMinutes` INTEGER NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `correctionReason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `EnergyRecordVersion_energyRecordId_versionNumber_key`(`energyRecordId`, `versionNumber`),
    INDEX `EnergyRecordVersion_energyRecordId_createdAt_idx`(`energyRecordId`, `createdAt`),
    INDEX `EnergyRecordVersion_occurredAt_idx`(`occurredAt`),
    INDEX `EnergyRecordVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `EnergyRecord` ADD CONSTRAINT `EnergyRecord_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EnergyRecord` ADD CONSTRAINT `EnergyRecord_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EnergyRecordVersion` ADD CONSTRAINT `EnergyRecordVersion_energyRecordId_fkey` FOREIGN KEY (`energyRecordId`) REFERENCES `EnergyRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EnergyRecordVersion` ADD CONSTRAINT `EnergyRecordVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ImmutableTriggers
CREATE TRIGGER `EnergyRecord_prevent_update`
BEFORE UPDATE ON `EnergyRecord`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Energy records are immutable';

CREATE TRIGGER `EnergyRecord_prevent_delete`
BEFORE DELETE ON `EnergyRecord`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Energy records are immutable';

CREATE TRIGGER `EnergyRecordVersion_prevent_update`
BEFORE UPDATE ON `EnergyRecordVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Energy record versions are immutable';

CREATE TRIGGER `EnergyRecordVersion_prevent_delete`
BEFORE DELETE ON `EnergyRecordVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Energy record versions are immutable';

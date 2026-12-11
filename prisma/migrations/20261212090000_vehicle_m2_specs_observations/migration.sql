-- ExtendAuditAction
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED') NOT NULL;

-- CreateTable
CREATE TABLE `VehicleSpecification` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `scope` ENUM('ORIGINAL', 'CURRENT') NOT NULL,
    `key` VARCHAR(40) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleSpecification_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `VehicleSpecification_vehicleId_scope_key_key`(`vehicleId`, `scope`, `key`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleSpecificationVersion` (
    `id` VARCHAR(30) NOT NULL,
    `specificationId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `value` VARCHAR(500) NULL,
    `unit` VARCHAR(20) NULL,
    `customLabel` VARCHAR(60) NULL,
    `source` ENUM('MANUAL', 'VIN_DECODE', 'DOCUMENT', 'SERVICE_RECORD', 'OTHER') NOT NULL,
    `sourceNote` VARCHAR(300) NULL,
    `confirmation` ENUM('CONFIRMED', 'UNCONFIRMED') NOT NULL,
    `isRemoved` BOOLEAN NOT NULL DEFAULT false,
    `reason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleSpecificationVersion_specificationId_createdAt_idx`(`specificationId`, `createdAt`),
    INDEX `VehicleSpecificationVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `VehicleSpecificationVersion_specificationId_versionNumber_key`(`specificationId`, `versionNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleObservation` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `source` ENUM('MANUAL') NOT NULL DEFAULT 'MANUAL',
    `externalKey` VARCHAR(100) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleObservation_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    INDEX `VehicleObservation_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `VehicleObservation_vehicleId_externalKey_key`(`vehicleId`, `externalKey`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleObservationVersion` (
    `id` VARCHAR(30) NOT NULL,
    `observationId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `observedAt` DATETIME(3) NOT NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `fuelLevelPercent` INTEGER NULL,
    `socPercent` INTEGER NULL,
    `rangeKm` INTEGER NULL,
    `isOdometerReset` BOOLEAN NOT NULL DEFAULT false,
    `confirmedBelowPrevious` BOOLEAN NOT NULL DEFAULT false,
    `confirmedAboveNext` BOOLEAN NOT NULL DEFAULT false,
    `notes` TEXT NULL,
    `isVoided` BOOLEAN NOT NULL DEFAULT false,
    `correctionReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleObservationVersion_observationId_createdAt_idx`(`observationId`, `createdAt`),
    INDEX `VehicleObservationVersion_observedAt_idx`(`observedAt`),
    INDEX `VehicleObservationVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `VehicleObservationVersion_observationId_versionNumber_key`(`observationId`, `versionNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `VehicleSpecification` ADD CONSTRAINT `VehicleSpecification_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleSpecification` ADD CONSTRAINT `VehicleSpecification_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleSpecificationVersion` ADD CONSTRAINT `VehicleSpecificationVersion_specificationId_fkey` FOREIGN KEY (`specificationId`) REFERENCES `VehicleSpecification`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleSpecificationVersion` ADD CONSTRAINT `VehicleSpecificationVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleObservation` ADD CONSTRAINT `VehicleObservation_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleObservation` ADD CONSTRAINT `VehicleObservation_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleObservationVersion` ADD CONSTRAINT `VehicleObservationVersion_observationId_fkey` FOREIGN KEY (`observationId`) REFERENCES `VehicleObservation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleObservationVersion` ADD CONSTRAINT `VehicleObservationVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ImmutableTriggers
CREATE TRIGGER `VehicleSpecification_prevent_update`
BEFORE UPDATE ON `VehicleSpecification`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle specifications are immutable';

CREATE TRIGGER `VehicleSpecification_prevent_delete`
BEFORE DELETE ON `VehicleSpecification`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle specifications are immutable';

CREATE TRIGGER `VehicleSpecificationVersion_prevent_update`
BEFORE UPDATE ON `VehicleSpecificationVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle specification versions are immutable';

CREATE TRIGGER `VehicleSpecificationVersion_prevent_delete`
BEFORE DELETE ON `VehicleSpecificationVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle specification versions are immutable';

CREATE TRIGGER `VehicleObservation_prevent_update`
BEFORE UPDATE ON `VehicleObservation`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle observations are immutable';

CREATE TRIGGER `VehicleObservation_prevent_delete`
BEFORE DELETE ON `VehicleObservation`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle observations are immutable';

CREATE TRIGGER `VehicleObservationVersion_prevent_update`
BEFORE UPDATE ON `VehicleObservationVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle observation versions are immutable';

CREATE TRIGGER `VehicleObservationVersion_prevent_delete`
BEFORE DELETE ON `VehicleObservationVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle observation versions are immutable';

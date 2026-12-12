-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED') NOT NULL;

-- CreateTable
CREATE TABLE `MaintenanceRule` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `ruleDraftId` VARCHAR(30) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `MaintenanceRule_ruleDraftId_key`(`ruleDraftId`),
    INDEX `MaintenanceRule_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MaintenanceRuleVersion` (
    `id` VARCHAR(30) NOT NULL,
    `ruleId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `itemName` VARCHAR(100) NOT NULL,
    `action` ENUM('REPLACE', 'INSPECT', 'TOP_UP', 'OTHER') NOT NULL,
    `kind` ENUM('INTERVAL', 'CONDITION', 'CBS') NOT NULL,
    `category` ENUM('MANUFACTURER', 'CUSTOM', 'MODIFICATION') NOT NULL,
    `firstIntervalKm` INTEGER NULL,
    `firstIntervalMonths` INTEGER NULL,
    `intervalKm` INTEGER NULL,
    `intervalMonths` INTEGER NULL,
    `condition` VARCHAR(500) NULL,
    `notes` VARCHAR(1000) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `changeReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MaintenanceRuleVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `MaintenanceRuleVersion_ruleId_versionNumber_key`(`ruleId`, `versionNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MaintenanceEvent` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `ruleId` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MaintenanceEvent_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    INDEX `MaintenanceEvent_ruleId_createdAt_idx`(`ruleId`, `createdAt`),
    INDEX `MaintenanceEvent_serviceRecordId_idx`(`serviceRecordId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MaintenanceEventVersion` (
    `id` VARCHAR(30) NOT NULL,
    `eventId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `kind` ENUM('REPLACE', 'INSPECT', 'TOP_UP', 'OTHER', 'BASELINE') NOT NULL,
    `performedOn` DATE NULL,
    `datePrecision` ENUM('DAY', 'MONTH', 'YEAR', 'UNKNOWN') NOT NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `notes` VARCHAR(1000) NULL,
    `isVoided` BOOLEAN NOT NULL DEFAULT false,
    `correctionReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MaintenanceEventVersion_createdByUserId_createdAt_idx`(`createdByUserId`, `createdAt`),
    UNIQUE INDEX `MaintenanceEventVersion_eventId_versionNumber_key`(`eventId`, `versionNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MaintenanceCbsReading` (
    `id` VARCHAR(30) NOT NULL,
    `ruleId` VARCHAR(30) NOT NULL,
    `observedOn` DATE NOT NULL,
    `dueOn` DATE NULL,
    `remainingKm` INTEGER NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `notes` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `MaintenanceCbsReading_ruleId_observedOn_idx`(`ruleId`, `observedOn`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `MaintenanceRule` ADD CONSTRAINT `MaintenanceRule_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceRule` ADD CONSTRAINT `MaintenanceRule_ruleDraftId_fkey` FOREIGN KEY (`ruleDraftId`) REFERENCES `RuleDraft`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceRule` ADD CONSTRAINT `MaintenanceRule_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceRuleVersion` ADD CONSTRAINT `MaintenanceRuleVersion_ruleId_fkey` FOREIGN KEY (`ruleId`) REFERENCES `MaintenanceRule`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceRuleVersion` ADD CONSTRAINT `MaintenanceRuleVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEvent` ADD CONSTRAINT `MaintenanceEvent_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEvent` ADD CONSTRAINT `MaintenanceEvent_ruleId_fkey` FOREIGN KEY (`ruleId`) REFERENCES `MaintenanceRule`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEvent` ADD CONSTRAINT `MaintenanceEvent_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEvent` ADD CONSTRAINT `MaintenanceEvent_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEventVersion` ADD CONSTRAINT `MaintenanceEventVersion_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `MaintenanceEvent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceEventVersion` ADD CONSTRAINT `MaintenanceEventVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceCbsReading` ADD CONSTRAINT `MaintenanceCbsReading_ruleId_fkey` FOREIGN KEY (`ruleId`) REFERENCES `MaintenanceRule`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceCbsReading` ADD CONSTRAINT `MaintenanceCbsReading_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- M5: every maintenance table is append-only. Rules and events change by
-- adding a version; nothing is ever updated or deleted in place.

CREATE TRIGGER `MaintenanceRule_prevent_update`
BEFORE UPDATE ON `MaintenanceRule`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance rules are immutable';

CREATE TRIGGER `MaintenanceRule_prevent_delete`
BEFORE DELETE ON `MaintenanceRule`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance rules cannot be deleted';

CREATE TRIGGER `MaintenanceRuleVersion_prevent_update`
BEFORE UPDATE ON `MaintenanceRuleVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance rule versions are immutable';

CREATE TRIGGER `MaintenanceRuleVersion_prevent_delete`
BEFORE DELETE ON `MaintenanceRuleVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance rule versions cannot be deleted';

CREATE TRIGGER `MaintenanceEvent_prevent_update`
BEFORE UPDATE ON `MaintenanceEvent`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance events are immutable';

CREATE TRIGGER `MaintenanceEvent_prevent_delete`
BEFORE DELETE ON `MaintenanceEvent`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance events cannot be deleted';

CREATE TRIGGER `MaintenanceEventVersion_prevent_update`
BEFORE UPDATE ON `MaintenanceEventVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance event versions are immutable';

CREATE TRIGGER `MaintenanceEventVersion_prevent_delete`
BEFORE DELETE ON `MaintenanceEventVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance event versions cannot be deleted';

CREATE TRIGGER `MaintenanceCbsReading_prevent_update`
BEFORE UPDATE ON `MaintenanceCbsReading`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'CBS readings are immutable';

CREATE TRIGGER `MaintenanceCbsReading_prevent_delete`
BEFORE DELETE ON `MaintenanceCbsReading`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'CBS readings cannot be deleted';

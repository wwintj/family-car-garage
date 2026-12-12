-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED', 'WORK_ORDER_DRAFT_CHANGED', 'WORK_ORDER_SUBMITTED', 'WORK_ORDER_CORRECTED', 'WARRANTY_POLICY_CHANGED', 'SERVICE_PACKAGE_CHANGED', 'WARRANTY_CLAIM_CHANGED', 'SERVICE_COVERAGE_CHANGED', 'MODIFICATION_CHANGED', 'ELECTRICITY_TARIFF_CHANGED', 'VEHICLE_EXPENSE_CREATED', 'VEHICLE_EXPENSE_CORRECTED', 'COST_EXPORTED') NOT NULL;

-- AlterTable
ALTER TABLE `EnergyRecordVersion` ADD COLUMN `batteryKwh` DECIMAL(10, 3) NULL,
    ADD COLUMN `chargingSite` ENUM('HOME', 'PUBLIC', 'WORKPLACE', 'OTHER') NULL,
    ADD COLUMN `costKind` ENUM('ACTUAL', 'ESTIMATED') NOT NULL DEFAULT 'ACTUAL',
    ADD COLUMN `qtyEstimated` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `tariffBreakdown` JSON NULL,
    ADD COLUMN `tariffRateId` VARCHAR(30) NULL;

-- CreateTable
CREATE TABLE `Tariff` (
    `id` VARCHAR(30) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `notes` VARCHAR(500) NULL,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Tariff_isArchived_name_idx`(`isArchived`, `name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TariffRate` (
    `id` VARCHAR(30) NOT NULL,
    `tariffId` VARCHAR(30) NOT NULL,
    `effectiveFrom` DATE NOT NULL,
    `kind` ENUM('FIXED', 'TIME_OF_USE') NOT NULL,
    `fixedPrice` DECIMAL(8, 4) NULL,
    `bands` JSON NULL,
    `note` VARCHAR(300) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TariffRate_tariffId_effectiveFrom_createdAt_idx`(`tariffId`, `effectiveFrom`, `createdAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `TariffRate_price_by_kind` CHECK ((`kind` = 'FIXED' AND `fixedPrice` IS NOT NULL AND `fixedPrice` >= 0 AND `bands` IS NULL) OR (`kind` = 'TIME_OF_USE' AND `fixedPrice` IS NULL AND `bands` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleExpense` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleExpense_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleExpenseVersion` (
    `id` VARCHAR(30) NOT NULL,
    `expenseId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `category` ENUM('INSURANCE', 'PARKING', 'TOLL', 'CAR_WASH', 'INSPECTION', 'TAX_FEE', 'FINE', 'ACCESSORY', 'OTHER') NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `amount` DECIMAL(12, 2) NULL,
    `paidOn` DATE NULL,
    `occurredOn` DATE NOT NULL,
    `coverageStart` DATE NULL,
    `coverageEnd` DATE NULL,
    `payee` VARCHAR(120) NULL,
    `attachmentId` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `isVoided` BOOLEAN NOT NULL DEFAULT false,
    `correctionReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VehicleExpenseVersion_occurredOn_idx`(`occurredOn`),
    INDEX `VehicleExpenseVersion_attachmentId_idx`(`attachmentId`),
    UNIQUE INDEX `VehicleExpenseVersion_expenseId_versionNumber_key`(`expenseId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `VehicleExpenseVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `VehicleExpenseVersion_correction_reason` CHECK (`versionNumber` = 1 OR `correctionReason` IS NOT NULL),
    CONSTRAINT `VehicleExpenseVersion_first_not_voided` CHECK (`versionNumber` > 1 OR `isVoided` = false),
    CONSTRAINT `VehicleExpenseVersion_amount_nonnegative` CHECK (`amount` IS NULL OR `amount` >= 0),
    CONSTRAINT `VehicleExpenseVersion_coverage_pair` CHECK ((`coverageStart` IS NULL) = (`coverageEnd` IS NULL)),
    CONSTRAINT `VehicleExpenseVersion_coverage_ordered` CHECK (`coverageStart` IS NULL OR `coverageEnd` >= `coverageStart`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddCheck
ALTER TABLE `EnergyRecordVersion` ADD CONSTRAINT `EnergyRecordVersion_batteryKwh_positive` CHECK (`batteryKwh` IS NULL OR `batteryKwh` > 0);

-- CreateIndex
CREATE INDEX `EnergyRecordVersion_tariffRateId_idx` ON `EnergyRecordVersion`(`tariffRateId`);

-- AddForeignKey
ALTER TABLE `EnergyRecordVersion` ADD CONSTRAINT `EnergyRecordVersion_tariffRateId_fkey` FOREIGN KEY (`tariffRateId`) REFERENCES `TariffRate`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Tariff` ADD CONSTRAINT `Tariff_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TariffRate` ADD CONSTRAINT `TariffRate_tariffId_fkey` FOREIGN KEY (`tariffId`) REFERENCES `Tariff`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TariffRate` ADD CONSTRAINT `TariffRate_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleExpense` ADD CONSTRAINT `VehicleExpense_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleExpense` ADD CONSTRAINT `VehicleExpense_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleExpenseVersion` ADD CONSTRAINT `VehicleExpenseVersion_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `VehicleExpense`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleExpenseVersion` ADD CONSTRAINT `VehicleExpenseVersion_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleExpenseVersion` ADD CONSTRAINT `VehicleExpenseVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only protection
CREATE TRIGGER `Tariff_guard_update`
BEFORE UPDATE ON `Tariff`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`id` <=> OLD.`id`) OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`) OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only tariff name, notes and archive flag may change';
  END IF;
END;

CREATE TRIGGER `Tariff_prevent_delete`
BEFORE DELETE ON `Tariff`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Tariffs cannot be deleted';

CREATE TRIGGER `TariffRate_prevent_update`
BEFORE UPDATE ON `TariffRate`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Tariff rates cannot be updated';

CREATE TRIGGER `TariffRate_prevent_delete`
BEFORE DELETE ON `TariffRate`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Tariff rates cannot be deleted';

CREATE TRIGGER `VehicleExpense_prevent_update`
BEFORE UPDATE ON `VehicleExpense`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle expenses cannot be updated';

CREATE TRIGGER `VehicleExpense_prevent_delete`
BEFORE DELETE ON `VehicleExpense`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle expenses cannot be deleted';

CREATE TRIGGER `VehicleExpenseVersion_prevent_update`
BEFORE UPDATE ON `VehicleExpenseVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle expense versions cannot be updated';

CREATE TRIGGER `VehicleExpenseVersion_prevent_delete`
BEFORE DELETE ON `VehicleExpenseVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Vehicle expense versions cannot be deleted';

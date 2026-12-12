-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED', 'WORK_ORDER_DRAFT_CHANGED', 'WORK_ORDER_SUBMITTED', 'WORK_ORDER_CORRECTED') NOT NULL;

-- CreateTable
CREATE TABLE `WorkOrderDraft` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'DISCARDED') NOT NULL DEFAULT 'DRAFT',
    `revision` INTEGER NOT NULL DEFAULT 1,
    `title` VARCHAR(120) NOT NULL,
    `payload` JSON NOT NULL,
    `serviceRecordId` VARCHAR(30) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedByUserId` VARCHAR(30) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `submittedAt` DATETIME(3) NULL,
    `submittedByUserId` VARCHAR(30) NULL,
    `discardedAt` DATETIME(3) NULL,
    `discardedByUserId` VARCHAR(30) NULL,

    UNIQUE INDEX `WorkOrderDraft_serviceRecordId_key`(`serviceRecordId`),
    INDEX `WorkOrderDraft_vehicleId_status_updatedAt_idx`(`vehicleId`, `status`, `updatedAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `WorkOrderDraft_revision_positive` CHECK (`revision` >= 1),
    CONSTRAINT `WorkOrderDraft_status_fields` CHECK ((`status` = 'DRAFT' AND `submittedAt` IS NULL AND `discardedAt` IS NULL) OR (`status` = 'SUBMITTED' AND `submittedAt` IS NOT NULL AND `discardedAt` IS NULL) OR (`status` = 'DISCARDED' AND `discardedAt` IS NOT NULL AND `submittedAt` IS NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WorkOrderVersion` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `orderNumber` VARCHAR(60) NULL,
    `laborHours` DECIMAL(6, 2) NULL,
    `laborCost` DECIMAL(12, 2) NULL,
    `correctionReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `WorkOrderVersion_serviceRecordId_versionNumber_key`(`serviceRecordId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `WorkOrderVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `WorkOrderVersion_laborHours_nonnegative` CHECK (`laborHours` IS NULL OR `laborHours` >= 0),
    CONSTRAINT `WorkOrderVersion_laborCost_nonnegative` CHECK (`laborCost` IS NULL OR `laborCost` >= 0),
    CONSTRAINT `WorkOrderVersion_correction_reason` CHECK (`versionNumber` = 1 OR `correctionReason` IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WorkOrderPart` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `operationId` VARCHAR(30) NULL,
    `replacesLineId` VARCHAR(30) NULL,
    `correctionReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `WorkOrderPart_operationId_key`(`operationId`),
    UNIQUE INDEX `WorkOrderPart_replacesLineId_key`(`replacesLineId`),
    INDEX `WorkOrderPart_serviceRecordId_createdAt_idx`(`serviceRecordId`, `createdAt`),
    INDEX `WorkOrderPart_partId_idx`(`partId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WorkOrderFile` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `attachmentId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WorkOrderFile_attachmentId_idx`(`attachmentId`),
    UNIQUE INDEX `WorkOrderFile_serviceRecordId_attachmentId_key`(`serviceRecordId`, `attachmentId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_updatedByUserId_fkey` FOREIGN KEY (`updatedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_submittedByUserId_fkey` FOREIGN KEY (`submittedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderDraft` ADD CONSTRAINT `WorkOrderDraft_discardedByUserId_fkey` FOREIGN KEY (`discardedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderVersion` ADD CONSTRAINT `WorkOrderVersion_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderVersion` ADD CONSTRAINT `WorkOrderVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderPart` ADD CONSTRAINT `WorkOrderPart_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderPart` ADD CONSTRAINT `WorkOrderPart_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderPart` ADD CONSTRAINT `WorkOrderPart_operationId_fkey` FOREIGN KEY (`operationId`) REFERENCES `InventoryOperation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderPart` ADD CONSTRAINT `WorkOrderPart_replacesLineId_fkey` FOREIGN KEY (`replacesLineId`) REFERENCES `WorkOrderPart`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderPart` ADD CONSTRAINT `WorkOrderPart_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderFile` ADD CONSTRAINT `WorkOrderFile_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderFile` ADD CONSTRAINT `WorkOrderFile_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WorkOrderFile` ADD CONSTRAINT `WorkOrderFile_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guards (M8). A draft changes only while it is a draft, and only once into
-- SUBMITTED or DISCARDED. Work order versions, stock lines and file links are
-- append-only: corrections add rows (and compensating stock operations).
CREATE TRIGGER `WorkOrderDraft_prevent_delete`
BEFORE DELETE ON `WorkOrderDraft`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order drafts cannot be deleted';

CREATE TRIGGER `WorkOrderDraft_guard_update`
BEFORE UPDATE ON `WorkOrderDraft`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'DRAFT'
    OR NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR NEW.`revision` <> OLD.`revision` + 1
    OR (NEW.`status` = 'SUBMITTED') <> (NEW.`serviceRecordId` IS NOT NULL)
    OR (NEW.`status` = 'SUBMITTED') <> (NEW.`submittedByUserId` IS NOT NULL)
    OR (NEW.`status` = 'DISCARDED') <> (NEW.`discardedByUserId` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Only an open draft may change, one revision at a time';
  END IF;
END;

-- Foreign-key columns cannot appear in CHECK constraints, so these are checked
-- on insert.
CREATE TRIGGER `WorkOrderDraft_guard_insert`
BEFORE INSERT ON `WorkOrderDraft`
FOR EACH ROW
BEGIN
  IF NEW.`status` <> 'DRAFT' OR NEW.`serviceRecordId` IS NOT NULL OR NEW.`revision` <> 1
    OR NEW.`submittedByUserId` IS NOT NULL OR NEW.`discardedByUserId` IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A work order draft starts open, at revision 1';
  END IF;
END;

CREATE TRIGGER `WorkOrderPart_guard_insert`
BEFORE INSERT ON `WorkOrderPart`
FOR EACH ROW
BEGIN
  IF (NEW.`operationId` IS NULL AND NEW.`replacesLineId` IS NULL)
    OR (NEW.`replacesLineId` IS NOT NULL AND NEW.`correctionReason` IS NULL) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A stock line needs an issue, and a replacement needs a reason';
  END IF;
END;

CREATE TRIGGER `WorkOrderVersion_prevent_update`
BEFORE UPDATE ON `WorkOrderVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order versions cannot be updated';

CREATE TRIGGER `WorkOrderVersion_prevent_delete`
BEFORE DELETE ON `WorkOrderVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order versions cannot be deleted';

CREATE TRIGGER `WorkOrderPart_prevent_update`
BEFORE UPDATE ON `WorkOrderPart`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order stock lines cannot be updated';

CREATE TRIGGER `WorkOrderPart_prevent_delete`
BEFORE DELETE ON `WorkOrderPart`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order stock lines cannot be deleted';

CREATE TRIGGER `WorkOrderFile_prevent_update`
BEFORE UPDATE ON `WorkOrderFile`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order file links cannot be updated';

CREATE TRIGGER `WorkOrderFile_prevent_delete`
BEFORE DELETE ON `WorkOrderFile`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Work order file links cannot be deleted';

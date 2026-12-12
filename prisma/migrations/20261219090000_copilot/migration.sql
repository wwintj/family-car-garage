-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED', 'WORK_ORDER_DRAFT_CHANGED', 'WORK_ORDER_SUBMITTED', 'WORK_ORDER_CORRECTED', 'WARRANTY_POLICY_CHANGED', 'SERVICE_PACKAGE_CHANGED', 'WARRANTY_CLAIM_CHANGED', 'SERVICE_COVERAGE_CHANGED', 'MODIFICATION_CHANGED', 'ELECTRICITY_TARIFF_CHANGED', 'VEHICLE_EXPENSE_CREATED', 'VEHICLE_EXPENSE_CORRECTED', 'COST_EXPORTED', 'AI_COPILOT_ASKED', 'AI_DRAFT_CREATED', 'AI_DRAFT_CONFIRMED', 'AI_DRAFT_DISCARDED') NOT NULL;

-- CreateTable
CREATE TABLE `AiDraft` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `kind` ENUM('ENERGY_RECORD', 'VEHICLE_EXPENSE', 'PART_PURCHASE', 'WORK_ORDER') NOT NULL,
    `source` ENUM('TEXT', 'IMAGE') NOT NULL,
    `attachmentId` VARCHAR(30) NULL,
    `suggestion` JSON NOT NULL,
    `warnings` JSON NOT NULL,
    `providerName` VARCHAR(80) NOT NULL,
    `modelLabel` VARCHAR(120) NOT NULL,
    `redactedCount` INTEGER NOT NULL DEFAULT 0,
    `status` ENUM('PENDING', 'CONFIRMING', 'CONFIRMED', 'DISCARDED') NOT NULL DEFAULT 'PENDING',
    `confirmStartedAt` DATETIME(3) NULL,
    `targetType` VARCHAR(30) NULL,
    `targetId` VARCHAR(30) NULL,
    `confirmedByUserId` VARCHAR(30) NULL,
    `confirmedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AiDraft_createdByUserId_status_createdAt_idx`(`createdByUserId`, `status`, `createdAt`),
    INDEX `AiDraft_vehicleId_status_createdAt_idx`(`vehicleId`, `status`, `createdAt`),
    INDEX `AiDraft_attachmentId_idx`(`attachmentId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_confirmedByUserId_fkey` FOREIGN KEY (`confirmedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity checks (columns without foreign-key actions only)
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_redacted_check` CHECK (`redactedCount` >= 0);
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_confirmed_check` CHECK (`status` <> 'CONFIRMED' OR (`targetType` IS NOT NULL AND `targetId` IS NOT NULL AND `confirmedAt` IS NOT NULL));
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_target_check` CHECK (`status` = 'CONFIRMED' OR (`targetType` IS NULL AND `targetId` IS NULL AND `confirmedAt` IS NULL));
ALTER TABLE `AiDraft` ADD CONSTRAINT `AiDraft_confirming_check` CHECK (`status` <> 'CONFIRMING' OR `confirmStartedAt` IS NOT NULL);

-- A draft is born pending; an image draft names its image, a text draft none.
CREATE TRIGGER `AiDraft_guard_insert`
BEFORE INSERT ON `AiDraft`
FOR EACH ROW
BEGIN
  IF NEW.`status` <> 'PENDING' OR NEW.`confirmedByUserId` IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AI drafts must start pending';
  END IF;
  IF (NEW.`source` = 'IMAGE') <> (NEW.`attachmentId` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Image drafts need exactly one image; text drafts none';
  END IF;
END;

-- The suggestion is what the model said and never changes; only the status
-- moves forward: pending -> confirming/discarded, confirming -> confirmed,
-- back to pending (write failed) or confirming again (interrupted retry).
CREATE TRIGGER `AiDraft_guard_update`
BEFORE UPDATE ON `AiDraft`
FOR EACH ROW
BEGIN
  IF OLD.`status` IN ('CONFIRMED', 'DISCARDED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Closed AI drafts cannot change';
  END IF;
  IF NOT (NEW.`id` <=> OLD.`id`) OR NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
     OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
     OR NOT (NEW.`kind` <=> OLD.`kind`) OR NOT (NEW.`source` <=> OLD.`source`)
     OR NOT (NEW.`attachmentId` <=> OLD.`attachmentId`)
     OR NOT (NEW.`suggestion` <=> OLD.`suggestion`)
     OR NOT (NEW.`warnings` <=> OLD.`warnings`)
     OR NOT (NEW.`providerName` <=> OLD.`providerName`)
     OR NOT (NEW.`modelLabel` <=> OLD.`modelLabel`)
     OR NOT (NEW.`redactedCount` <=> OLD.`redactedCount`)
     OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AI draft content cannot change';
  END IF;
  IF NOT (
       (OLD.`status` = 'PENDING' AND NEW.`status` IN ('CONFIRMING', 'DISCARDED'))
    OR (OLD.`status` = 'CONFIRMING' AND NEW.`status` IN ('CONFIRMING', 'CONFIRMED', 'PENDING'))
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid AI draft status change';
  END IF;
  IF (NEW.`status` = 'CONFIRMED') <> (NEW.`confirmedByUserId` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only confirmed AI drafts name who confirmed them';
  END IF;
END;

CREATE TRIGGER `AiDraft_prevent_delete`
BEFORE DELETE ON `AiDraft`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'AI drafts cannot be deleted';

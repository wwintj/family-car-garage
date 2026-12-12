-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED') NOT NULL;

-- AlterTable
ALTER TABLE `MaintenanceRuleVersion` ADD COLUMN `reminderDays` VARCHAR(40) NOT NULL DEFAULT '90,30,7,0',
    ADD COLUMN `reminderKm` VARCHAR(60) NOT NULL DEFAULT '1000,0';

-- CreateTable
CREATE TABLE `MaintenanceReminder` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `ruleId` VARCHAR(30) NOT NULL,
    `direction` ENUM('DATE', 'MILEAGE') NOT NULL,
    `dueDate` DATE NULL,
    `dueKm` DECIMAL(10, 1) NULL,
    `offsetValue` INTEGER NOT NULL,
    `scheduledOn` DATE NULL,
    `dedupeKey` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'SENT', 'CANCELLED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `sentAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `cancelReason` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MaintenanceReminder_dedupeKey_key`(`dedupeKey`),
    INDEX `MaintenanceReminder_vehicleId_status_idx`(`vehicleId`, `status`),
    INDEX `MaintenanceReminder_ruleId_direction_idx`(`ruleId`, `direction`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Notification` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `reminderId` VARCHAR(30) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `body` VARCHAR(500) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `readAt` DATETIME(3) NULL,

    INDEX `Notification_userId_readAt_createdAt_idx`(`userId`, `readAt`, `createdAt`),
    UNIQUE INDEX `Notification_reminderId_userId_key`(`reminderId`, `userId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `JobLease` (
    `name` VARCHAR(64) NOT NULL,
    `holder` VARCHAR(64) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `JobRun` (
    `id` VARCHAR(30) NOT NULL,
    `jobName` VARCHAR(64) NOT NULL,
    `trigger` ENUM('SCHEDULED', 'MANUAL') NOT NULL,
    `triggeredByUserId` VARCHAR(30) NULL,
    `status` ENUM('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED') NOT NULL DEFAULT 'RUNNING',
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,
    `vehicleCount` INTEGER NOT NULL DEFAULT 0,
    `failedVehicles` INTEGER NOT NULL DEFAULT 0,
    `counts` JSON NULL,

    INDEX `JobRun_jobName_startedAt_idx`(`jobName`, `startedAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `MaintenanceReminder` ADD CONSTRAINT `MaintenanceReminder_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MaintenanceReminder` ADD CONSTRAINT `MaintenanceReminder_ruleId_fkey` FOREIGN KEY (`ruleId`) REFERENCES `MaintenanceRule`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_reminderId_fkey` FOREIGN KEY (`reminderId`) REFERENCES `MaintenanceReminder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `JobRun` ADD CONSTRAINT `JobRun_triggeredByUserId_fkey` FOREIGN KEY (`triggeredByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- The single-runner lease row for the reminder job.
INSERT INTO `JobLease` (`name`, `holder`, `leaseUntil`, `updatedAt`)
VALUES ('maintenance-reminders', NULL, NULL, CURRENT_TIMESTAMP(3));

-- Reminders are history: never deleted. Identity and due values never
-- change; status only moves forward (a cancelled reminder may come back
-- when a correction makes it needed again). Sent stays sent.
CREATE TRIGGER `MaintenanceReminder_prevent_delete`
BEFORE DELETE ON `MaintenanceReminder`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Maintenance reminders cannot be deleted';

CREATE TRIGGER `MaintenanceReminder_guard_update`
BEFORE UPDATE ON `MaintenanceReminder`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`ruleId` <=> OLD.`ruleId`)
    OR NOT (NEW.`direction` <=> OLD.`direction`)
    OR NOT (NEW.`dueDate` <=> OLD.`dueDate`)
    OR NOT (NEW.`dueKm` <=> OLD.`dueKm`)
    OR NOT (NEW.`offsetValue` <=> OLD.`offsetValue`)
    OR NOT (NEW.`scheduledOn` <=> OLD.`scheduledOn`)
    OR NOT (NEW.`dedupeKey` <=> OLD.`dedupeKey`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR NOT (
      (OLD.`status` = 'PENDING'
        AND NEW.`status` IN ('PENDING', 'SENT', 'CANCELLED', 'SKIPPED'))
      OR (OLD.`status` = 'CANCELLED' AND NEW.`status` IN ('CANCELLED', 'PENDING'))
      OR (OLD.`status` = 'SENT' AND NEW.`status` = 'SENT')
      OR (OLD.`status` = 'SKIPPED' AND NEW.`status` = 'SKIPPED')
    )
    OR (
      NOT (NEW.`sentAt` <=> OLD.`sentAt`)
      AND NOT (OLD.`status` = 'PENDING' AND NEW.`status` = 'SENT')
    ) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Maintenance reminder history is immutable';
  END IF;
END;

-- Notifications are never deleted; only the read time may be set, once.
CREATE TRIGGER `Notification_prevent_delete`
BEFORE DELETE ON `Notification`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Notifications cannot be deleted';

CREATE TRIGGER `Notification_guard_update`
BEFORE UPDATE ON `Notification`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`userId` <=> OLD.`userId`)
    OR NOT (NEW.`reminderId` <=> OLD.`reminderId`)
    OR NOT (NEW.`title` <=> OLD.`title`)
    OR NOT (NEW.`body` <=> OLD.`body`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR (OLD.`readAt` IS NOT NULL AND NOT (NEW.`readAt` <=> OLD.`readAt`)) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Notifications are immutable';
  END IF;
END;

-- Job runs are kept; a finished run never changes.
CREATE TRIGGER `JobRun_prevent_delete`
BEFORE DELETE ON `JobRun`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Job runs cannot be deleted';

CREATE TRIGGER `JobRun_guard_update`
BEFORE UPDATE ON `JobRun`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`jobName` <=> OLD.`jobName`)
    OR NOT (NEW.`trigger` <=> OLD.`trigger`)
    OR NOT (NEW.`triggeredByUserId` <=> OLD.`triggeredByUserId`)
    OR NOT (NEW.`startedAt` <=> OLD.`startedAt`)
    OR OLD.`finishedAt` IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Finished job runs are immutable';
  END IF;
END;

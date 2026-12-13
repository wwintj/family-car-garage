-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED', 'WORK_ORDER_DRAFT_CHANGED', 'WORK_ORDER_SUBMITTED', 'WORK_ORDER_CORRECTED', 'WARRANTY_POLICY_CHANGED', 'SERVICE_PACKAGE_CHANGED', 'WARRANTY_CLAIM_CHANGED', 'SERVICE_COVERAGE_CHANGED', 'MODIFICATION_CHANGED', 'ELECTRICITY_TARIFF_CHANGED', 'VEHICLE_EXPENSE_CREATED', 'VEHICLE_EXPENSE_CORRECTED', 'COST_EXPORTED', 'AI_COPILOT_ASKED', 'AI_DRAFT_CREATED', 'AI_DRAFT_CONFIRMED', 'AI_DRAFT_DISCARDED', 'NOTIFY_CHANNEL_CREATED', 'NOTIFY_CHANNEL_UPDATED', 'NOTIFY_CHANNEL_DISABLED', 'NOTIFY_CHANNEL_TESTED', 'CALENDAR_EXPORTED') NOT NULL;

-- AlterTable
ALTER TABLE `Notification` ADD COLUMN `expiryId` VARCHAR(30) NULL,
    MODIFY `reminderId` VARCHAR(30) NULL;

-- CreateTable
CREATE TABLE `ExpiryReminder` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `sourceKind` ENUM('WARRANTY', 'PACKAGE') NOT NULL,
    `sourceId` VARCHAR(30) NOT NULL,
    `dueDate` DATE NOT NULL,
    `offsetDays` INTEGER NOT NULL,
    `scheduledOn` DATE NOT NULL,
    `dedupeKey` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'SENT', 'CANCELLED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `sentAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `cancelReason` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ExpiryReminder_dedupeKey_key`(`dedupeKey`),
    INDEX `ExpiryReminder_vehicleId_status_idx`(`vehicleId`, `status`),
    INDEX `ExpiryReminder_sourceKind_sourceId_idx`(`sourceKind`, `sourceId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NotificationChannel` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `kind` ENUM('BARK', 'WECOM_BOT', 'WEBHOOK', 'WEB_PUSH') NOT NULL,
    `label` VARCHAR(60) NOT NULL,
    `ciphertext` TEXT NOT NULL,
    `iv` VARCHAR(32) NOT NULL,
    `authTag` VARCHAR(32) NOT NULL,
    `keyId` VARCHAR(16) NOT NULL,
    `hint` VARCHAR(120) NOT NULL,
    `endpointHash` CHAR(64) NULL,
    `showDetails` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('ACTIVE', 'PAUSED', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `failureCount` INTEGER NOT NULL DEFAULT 0,
    `lastSuccessAt` DATETIME(3) NULL,
    `lastFailureAt` DATETIME(3) NULL,
    `disabledAt` DATETIME(3) NULL,
    `disabledReason` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `NotificationChannel_endpointHash_key`(`endpointHash`),
    INDEX `NotificationChannel_userId_status_idx`(`userId`, `status`),
    INDEX `NotificationChannel_status_idx`(`status`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NotificationDelivery` (
    `id` VARCHAR(30) NOT NULL,
    `notificationId` VARCHAR(30) NOT NULL,
    `channelId` VARCHAR(30) NOT NULL,
    `status` ENUM('PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `claimedAt` DATETIME(3) NULL,
    `lastError` VARCHAR(40) NULL,
    `sentAt` DATETIME(3) NULL,
    `cancelReason` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `NotificationDelivery_status_nextAttemptAt_idx`(`status`, `nextAttemptAt`),
    INDEX `NotificationDelivery_channelId_createdAt_idx`(`channelId`, `createdAt`),
    UNIQUE INDEX `NotificationDelivery_notificationId_channelId_key`(`notificationId`, `channelId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Notification_expiryId_userId_key` ON `Notification`(`expiryId`, `userId`);

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_expiryId_fkey` FOREIGN KEY (`expiryId`) REFERENCES `ExpiryReminder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ExpiryReminder` ADD CONSTRAINT `ExpiryReminder_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationChannel` ADD CONSTRAINT `NotificationChannel_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_notificationId_fkey` FOREIGN KEY (`notificationId`) REFERENCES `Notification`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_channelId_fkey` FOREIGN KEY (`channelId`) REFERENCES `NotificationChannel`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity checks (columns without foreign-key actions only)
ALTER TABLE `ExpiryReminder` ADD CONSTRAINT `ExpiryReminder_offset_check` CHECK (`offsetDays` >= 0 AND `offsetDays` <= 365);
ALTER TABLE `NotificationChannel` ADD CONSTRAINT `NotificationChannel_failures_check` CHECK (`failureCount` >= 0);
ALTER TABLE `NotificationChannel` ADD CONSTRAINT `NotificationChannel_disabled_check` CHECK ((`status` = 'DISABLED') = (`disabledAt` IS NOT NULL));
-- A browser subscription is identified by its endpoint hash until disabled;
-- disabling clears it so the same browser can subscribe again.
ALTER TABLE `NotificationChannel` ADD CONSTRAINT `NotificationChannel_push_check` CHECK ((`kind` <> 'WEB_PUSH' AND `endpointHash` IS NULL) OR (`kind` = 'WEB_PUSH' AND (`endpointHash` IS NOT NULL OR `status` = 'DISABLED')));
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_attempts_check` CHECK (`attempts` >= 0);
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_sent_check` CHECK ((`status` = 'SENT') = (`sentAt` IS NOT NULL));
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_sending_check` CHECK (`status` <> 'SENDING' OR `claimedAt` IS NOT NULL);

-- A notification has exactly one source: a maintenance reminder or an expiry.
CREATE TRIGGER `Notification_guard_insert`
BEFORE INSERT ON `Notification`
FOR EACH ROW
BEGIN
  IF (NEW.`reminderId` IS NULL) = (NEW.`expiryId` IS NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A notification needs exactly one source';
  END IF;
END;

-- Same rule as M6, now also covering the expiry source.
DROP TRIGGER `Notification_guard_update`;

CREATE TRIGGER `Notification_guard_update`
BEFORE UPDATE ON `Notification`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`userId` <=> OLD.`userId`)
    OR NOT (NEW.`reminderId` <=> OLD.`reminderId`)
    OR NOT (NEW.`expiryId` <=> OLD.`expiryId`)
    OR NOT (NEW.`title` <=> OLD.`title`)
    OR NOT (NEW.`body` <=> OLD.`body`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR (OLD.`readAt` IS NOT NULL AND NOT (NEW.`readAt` <=> OLD.`readAt`)) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Notifications are immutable';
  END IF;
END;

-- Expiry reminders are never deleted; their identity never changes.
CREATE TRIGGER `ExpiryReminder_prevent_delete`
BEFORE DELETE ON `ExpiryReminder`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Expiry reminders cannot be deleted';

CREATE TRIGGER `ExpiryReminder_guard_update`
BEFORE UPDATE ON `ExpiryReminder`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`sourceKind` <=> OLD.`sourceKind`)
    OR NOT (NEW.`sourceId` <=> OLD.`sourceId`)
    OR NOT (NEW.`dueDate` <=> OLD.`dueDate`)
    OR NOT (NEW.`offsetDays` <=> OLD.`offsetDays`)
    OR NOT (NEW.`scheduledOn` <=> OLD.`scheduledOn`)
    OR NOT (NEW.`dedupeKey` <=> OLD.`dedupeKey`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR (OLD.`status` = 'SENT' AND NEW.`status` <> 'SENT') THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Expiry reminder history is immutable';
  END IF;
END;

-- Channels are never deleted; the owner, kind and target never change, and
-- a disabled channel stays disabled.
CREATE TRIGGER `NotificationChannel_prevent_delete`
BEFORE DELETE ON `NotificationChannel`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Notification channels cannot be deleted';

CREATE TRIGGER `NotificationChannel_guard_insert`
BEFORE INSERT ON `NotificationChannel`
FOR EACH ROW
BEGIN
  IF NEW.`status` <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Notification channels start active';
  END IF;
END;

CREATE TRIGGER `NotificationChannel_guard_update`
BEFORE UPDATE ON `NotificationChannel`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`userId` <=> OLD.`userId`)
    OR NOT (NEW.`kind` <=> OLD.`kind`)
    OR NOT (NEW.`ciphertext` <=> OLD.`ciphertext`)
    OR NOT (NEW.`iv` <=> OLD.`iv`)
    OR NOT (NEW.`authTag` <=> OLD.`authTag`)
    OR NOT (NEW.`keyId` <=> OLD.`keyId`)
    OR (NOT (NEW.`endpointHash` <=> OLD.`endpointHash`)
      AND NOT (NEW.`endpointHash` IS NULL AND NEW.`status` = 'DISABLED'))
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR (OLD.`status` = 'DISABLED' AND NOT (NEW.`status` <=> OLD.`status`
      AND NEW.`disabledAt` <=> OLD.`disabledAt`
      AND NEW.`disabledReason` <=> OLD.`disabledReason`)) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Notification channel identity is immutable';
  END IF;
END;

-- Deliveries are kept; a finished one never changes and they only move
-- forward: PENDING -> SENDING -> SENT / FAILED / PENDING (retry), and any
-- unfinished one may be cancelled.
CREATE TRIGGER `NotificationDelivery_prevent_delete`
BEFORE DELETE ON `NotificationDelivery`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Notification deliveries cannot be deleted';

CREATE TRIGGER `NotificationDelivery_guard_insert`
BEFORE INSERT ON `NotificationDelivery`
FOR EACH ROW
BEGIN
  IF NEW.`status` <> 'PENDING' OR NEW.`attempts` <> 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Deliveries start pending';
  END IF;
END;

CREATE TRIGGER `NotificationDelivery_guard_update`
BEFORE UPDATE ON `NotificationDelivery`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`notificationId` <=> OLD.`notificationId`)
    OR NOT (NEW.`channelId` <=> OLD.`channelId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR NEW.`attempts` < OLD.`attempts`
    OR OLD.`status` IN ('SENT', 'FAILED', 'CANCELLED')
    OR (OLD.`status` = 'PENDING' AND NEW.`status` NOT IN ('PENDING', 'SENDING', 'CANCELLED'))
    OR (OLD.`status` = 'SENDING' AND NEW.`status` NOT IN ('SENDING', 'SENT', 'FAILED', 'PENDING', 'CANCELLED')) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Notification delivery history is immutable';
  END IF;
END;

-- Lease row for the delivery job (same mechanism as the reminder job).
INSERT INTO `JobLease` (`name`, `holder`, `leaseUntil`, `updatedAt`)
VALUES ('notification-delivery', NULL, NULL, CURRENT_TIMESTAMP(3));

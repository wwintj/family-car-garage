-- ExtendAuditAction
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED') NOT NULL;

-- CreateTable
CREATE TABLE `AiSetting` (
    `id` VARCHAR(32) NOT NULL,
    `isEnabled` BOOLEAN NOT NULL DEFAULT false,
    `allowMembers` BOOLEAN NOT NULL DEFAULT false,
    `monthlyBudget` DECIMAL(12, 2) NULL,
    `budgetCurrency` CHAR(3) NOT NULL DEFAULT 'CNY',
    `perUserMonthlyRequestLimit` INTEGER NULL,
    `maxConcurrentPerUser` INTEGER NOT NULL DEFAULT 2,
    `updatedByUserId` VARCHAR(30) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiProvider` (
    `id` VARCHAR(30) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `protocol` ENUM('OPENAI_COMPATIBLE') NOT NULL DEFAULT 'OPENAI_COMPATIBLE',
    `baseUrl` VARCHAR(500) NOT NULL,
    `isLocalEndpoint` BOOLEAN NOT NULL DEFAULT false,
    `apiKeyCiphertext` TEXT NULL,
    `apiKeyIv` VARCHAR(32) NULL,
    `apiKeyAuthTag` VARCHAR(32) NULL,
    `apiKeyKeyId` CHAR(16) NULL,
    `apiKeyLast4` VARCHAR(4) NULL,
    `timeoutMs` INTEGER NOT NULL DEFAULT 30000,
    `isEnabled` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AiProvider_name_key`(`name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiModel` (
    `id` VARCHAR(30) NOT NULL,
    `providerId` VARCHAR(30) NOT NULL,
    `modelId` VARCHAR(200) NOT NULL,
    `displayName` VARCHAR(100) NOT NULL,
    `supportsVision` BOOLEAN NOT NULL DEFAULT false,
    `supportsJson` BOOLEAN NOT NULL DEFAULT false,
    `supportsTools` BOOLEAN NOT NULL DEFAULT false,
    `inputPricePerMillion` DECIMAL(12, 4) NULL,
    `outputPricePerMillion` DECIMAL(12, 4) NULL,
    `priceCurrency` CHAR(3) NOT NULL DEFAULT 'CNY',
    `maxOutputTokens` INTEGER NOT NULL DEFAULT 1024,
    `isEnabled` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AiModel_providerId_modelId_key`(`providerId`, `modelId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiTaskRoute` (
    `id` VARCHAR(30) NOT NULL,
    `task` ENUM('GENERAL_CHAT', 'DOCUMENT_EXTRACTION', 'VISION_OCR', 'DRAFT_GENERATION') NOT NULL,
    `primaryModelId` VARCHAR(30) NOT NULL,
    `fallbackModelId` VARCHAR(30) NULL,
    `allowCrossProviderFallback` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AiTaskRoute_task_key`(`task`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiUsage` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `task` ENUM('GENERAL_CHAT', 'DOCUMENT_EXTRACTION', 'VISION_OCR', 'DRAFT_GENERATION') NOT NULL,
    `providerName` VARCHAR(60) NOT NULL,
    `modelId` VARCHAR(200) NOT NULL,
    `isFallback` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('RESERVED', 'SUCCEEDED', 'FAILED') NOT NULL DEFAULT 'RESERVED',
    `periodMonth` CHAR(7) NOT NULL,
    `reservedCost` DECIMAL(14, 6) NULL,
    `inputTokens` INTEGER NULL,
    `outputTokens` INTEGER NULL,
    `cost` DECIMAL(14, 6) NULL,
    `costStatus` ENUM('ESTIMATED', 'ESTIMATED_NO_USAGE', 'UNKNOWN_PRICE', 'NONE') NOT NULL DEFAULT 'NONE',
    `currency` CHAR(3) NOT NULL,
    `errorCode` VARCHAR(40) NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,

    INDEX `AiUsage_periodMonth_status_idx`(`periodMonth`, `status`),
    INDEX `AiUsage_userId_periodMonth_idx`(`userId`, `periodMonth`),
    INDEX `AiUsage_userId_status_idx`(`userId`, `status`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AiSetting` ADD CONSTRAINT `AiSetting_updatedByUserId_fkey` FOREIGN KEY (`updatedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiModel` ADD CONSTRAINT `AiModel_providerId_fkey` FOREIGN KEY (`providerId`) REFERENCES `AiProvider`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiTaskRoute` ADD CONSTRAINT `AiTaskRoute_primaryModelId_fkey` FOREIGN KEY (`primaryModelId`) REFERENCES `AiModel`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiTaskRoute` ADD CONSTRAINT `AiTaskRoute_fallbackModelId_fkey` FOREIGN KEY (`fallbackModelId`) REFERENCES `AiModel`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiUsage` ADD CONSTRAINT `AiUsage_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- SeedDisabledAiSetting (AI is off by default)
INSERT INTO `AiSetting` (`id`, `isEnabled`, `allowMembers`, `budgetCurrency`, `maxConcurrentPerUser`, `updatedAt`)
VALUES ('global', false, false, 'CNY', 2, CURRENT_TIMESTAMP(3));

-- AiUsage rows are never deleted; only RESERVED rows may be settled once.
CREATE TRIGGER `AiUsage_prevent_delete`
BEFORE DELETE ON `AiUsage`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'AI usage records cannot be deleted';

CREATE TRIGGER `AiUsage_prevent_settled_update`
BEFORE UPDATE ON `AiUsage`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'RESERVED'
    OR NEW.`userId` <> OLD.`userId`
    OR NEW.`task` <> OLD.`task`
    OR NEW.`periodMonth` <> OLD.`periodMonth`
    OR NEW.`startedAt` <> OLD.`startedAt` THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Settled AI usage records are immutable';
  END IF;
END;

-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED') NOT NULL;

-- CreateTable
CREATE TABLE `Attachment` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `uploadedByUserId` VARCHAR(30) NOT NULL,
    `storageKey` CHAR(32) NOT NULL,
    `originalName` VARCHAR(200) NOT NULL,
    `mimeType` VARCHAR(100) NOT NULL,
    `sizeBytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'ACTIVE', 'FAILED', 'ARCHIVED') NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `activatedAt` DATETIME(3) NULL,
    `archivedAt` DATETIME(3) NULL,
    `archivedByUserId` VARCHAR(30) NULL,

    UNIQUE INDEX `Attachment_storageKey_key`(`storageKey`),
    INDEX `Attachment_vehicleId_status_createdAt_idx`(`vehicleId`, `status`, `createdAt`),
    INDEX `Attachment_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `Attachment_uploadedByUserId_createdAt_idx`(`uploadedByUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Document` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `category` ENUM('OWNER_MANUAL', 'MAINTENANCE_MANUAL', 'WARRANTY', 'TECHNICAL_BULLETIN', 'PARTS_CATALOG', 'OTHER') NOT NULL,
    `trustLevel` ENUM('OFFICIAL', 'THIRD_PARTY', 'USER_EXPERIENCE') NOT NULL,
    `region` VARCHAR(60) NULL,
    `applicability` VARCHAR(500) NULL,
    `officialUrl` VARCHAR(500) NULL,
    `notes` TEXT NULL,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Document_vehicleId_isArchived_idx`(`vehicleId`, `isArchived`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DocumentVersion` (
    `id` VARCHAR(30) NOT NULL,
    `documentId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `versionLabel` VARCHAR(100) NULL,
    `publishedOn` DATE NULL,
    `retrievedOn` DATE NULL,
    `confirmedOn` DATE NULL,
    `attachmentId` VARCHAR(30) NOT NULL,
    `parseStatus` ENUM('PENDING', 'PARSED', 'FAILED', 'UNSUPPORTED') NOT NULL DEFAULT 'PENDING',
    `pageCount` INTEGER NULL,
    `chunkCount` INTEGER NOT NULL DEFAULT 0,
    `parseError` VARCHAR(60) NULL,
    `parsedAt` DATETIME(3) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `DocumentVersion_attachmentId_idx`(`attachmentId`),
    UNIQUE INDEX `DocumentVersion_documentId_versionNumber_key`(`documentId`, `versionNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DocumentChunk` (
    `id` VARCHAR(30) NOT NULL,
    `versionId` VARCHAR(30) NOT NULL,
    `ordinal` INTEGER NOT NULL,
    `pageNumber` INTEGER NULL,
    `sectionTitle` VARCHAR(200) NULL,
    `charStart` INTEGER NOT NULL,
    `charEnd` INTEGER NOT NULL,
    `text` TEXT NOT NULL,

    INDEX `DocumentChunk_versionId_pageNumber_idx`(`versionId`, `pageNumber`),
    UNIQUE INDEX `DocumentChunk_versionId_ordinal_key`(`versionId`, `ordinal`),
    -- ngram so that Chinese text is searchable (token size 2 by default).
    FULLTEXT INDEX `DocumentChunk_text_idx`(`text`) WITH PARSER ngram,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RuleDraft` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `documentVersionId` VARCHAR(30) NULL,
    `itemName` VARCHAR(100) NOT NULL,
    `action` ENUM('REPLACE', 'INSPECT', 'OTHER') NOT NULL,
    `firstIntervalKm` INTEGER NULL,
    `firstIntervalMonths` INTEGER NULL,
    `intervalKm` INTEGER NULL,
    `intervalMonths` INTEGER NULL,
    `condition` VARCHAR(500) NULL,
    `notes` VARCHAR(1000) NULL,
    `origin` ENUM('MANUAL', 'AI') NOT NULL,
    `status` ENUM('PENDING_REVIEW', 'CONFIRMED', 'REJECTED') NOT NULL DEFAULT 'PENDING_REVIEW',
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `reviewedByUserId` VARCHAR(30) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewNote` VARCHAR(500) NULL,

    INDEX `RuleDraft_vehicleId_status_idx`(`vehicleId`, `status`),
    INDEX `RuleDraft_documentVersionId_idx`(`documentVersionId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SourceReference` (
    `id` VARCHAR(30) NOT NULL,
    `ruleDraftId` VARCHAR(30) NOT NULL,
    `documentVersionId` VARCHAR(30) NOT NULL,
    `chunkId` VARCHAR(30) NULL,
    `pageNumber` INTEGER NULL,
    `excerpt` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SourceReference_ruleDraftId_idx`(`ruleDraftId`),
    INDEX `SourceReference_documentVersionId_idx`(`documentVersionId`),
    INDEX `SourceReference_chunkId_idx`(`chunkId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_uploadedByUserId_fkey` FOREIGN KEY (`uploadedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Attachment` ADD CONSTRAINT `Attachment_archivedByUserId_fkey` FOREIGN KEY (`archivedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Document` ADD CONSTRAINT `Document_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentVersion` ADD CONSTRAINT `DocumentVersion_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `Document`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentVersion` ADD CONSTRAINT `DocumentVersion_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentVersion` ADD CONSTRAINT `DocumentVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DocumentChunk` ADD CONSTRAINT `DocumentChunk_versionId_fkey` FOREIGN KEY (`versionId`) REFERENCES `DocumentVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RuleDraft` ADD CONSTRAINT `RuleDraft_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RuleDraft` ADD CONSTRAINT `RuleDraft_documentVersionId_fkey` FOREIGN KEY (`documentVersionId`) REFERENCES `DocumentVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RuleDraft` ADD CONSTRAINT `RuleDraft_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `RuleDraft` ADD CONSTRAINT `RuleDraft_reviewedByUserId_fkey` FOREIGN KEY (`reviewedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SourceReference` ADD CONSTRAINT `SourceReference_ruleDraftId_fkey` FOREIGN KEY (`ruleDraftId`) REFERENCES `RuleDraft`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SourceReference` ADD CONSTRAINT `SourceReference_documentVersionId_fkey` FOREIGN KEY (`documentVersionId`) REFERENCES `DocumentVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SourceReference` ADD CONSTRAINT `SourceReference_chunkId_fkey` FOREIGN KEY (`chunkId`) REFERENCES `DocumentChunk`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Attachments are never deleted. Their identity never changes, and status
-- only moves PENDING -> ACTIVE | FAILED, or ACTIVE -> ARCHIVED.
CREATE TRIGGER `Attachment_prevent_delete`
BEFORE DELETE ON `Attachment`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Attachments cannot be deleted';

CREATE TRIGGER `Attachment_guard_update`
BEFORE UPDATE ON `Attachment`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`uploadedByUserId` <=> OLD.`uploadedByUserId`)
    OR NOT (NEW.`storageKey` <=> OLD.`storageKey`)
    OR NOT (NEW.`originalName` <=> OLD.`originalName`)
    OR NOT (NEW.`mimeType` <=> OLD.`mimeType`)
    OR NOT (NEW.`sizeBytes` <=> OLD.`sizeBytes`)
    OR NOT (NEW.`sha256` <=> OLD.`sha256`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR NOT (
      (OLD.`status` = 'PENDING' AND NEW.`status` IN ('ACTIVE', 'FAILED'))
      OR (OLD.`status` = 'ACTIVE' AND NEW.`status` = 'ARCHIVED')
    ) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Attachment records are immutable';
  END IF;
END;

-- Documents are archived, never deleted; owner vehicle and creator are fixed.
CREATE TRIGGER `Document_prevent_delete`
BEFORE DELETE ON `Document`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Documents cannot be deleted';

CREATE TRIGGER `Document_guard_update`
BEFORE UPDATE ON `Document`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Document owner fields are immutable';
  END IF;
END;

-- Document versions are append-only. Only the parse result may be written,
-- and only until a parse has succeeded.
CREATE TRIGGER `DocumentVersion_prevent_delete`
BEFORE DELETE ON `DocumentVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Document versions cannot be deleted';

CREATE TRIGGER `DocumentVersion_guard_update`
BEFORE UPDATE ON `DocumentVersion`
FOR EACH ROW
BEGIN
  IF OLD.`parseStatus` = 'PARSED'
    OR NOT (NEW.`documentId` <=> OLD.`documentId`)
    OR NOT (NEW.`versionNumber` <=> OLD.`versionNumber`)
    OR NOT (NEW.`versionLabel` <=> OLD.`versionLabel`)
    OR NOT (NEW.`publishedOn` <=> OLD.`publishedOn`)
    OR NOT (NEW.`retrievedOn` <=> OLD.`retrievedOn`)
    OR NOT (NEW.`confirmedOn` <=> OLD.`confirmedOn`)
    OR NOT (NEW.`attachmentId` <=> OLD.`attachmentId`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Document versions are immutable';
  END IF;
END;

-- Parsed chunks are insert-only.
CREATE TRIGGER `DocumentChunk_prevent_update`
BEFORE UPDATE ON `DocumentChunk`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Document chunks are immutable';

CREATE TRIGGER `DocumentChunk_prevent_delete`
BEFORE DELETE ON `DocumentChunk`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Document chunks cannot be deleted';

-- Rule drafts can be edited only while pending review; never deleted.
CREATE TRIGGER `RuleDraft_prevent_delete`
BEFORE DELETE ON `RuleDraft`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Rule drafts cannot be deleted';

CREATE TRIGGER `RuleDraft_guard_update`
BEFORE UPDATE ON `RuleDraft`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'PENDING_REVIEW'
    OR NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`documentVersionId` <=> OLD.`documentVersionId`)
    OR NOT (NEW.`origin` <=> OLD.`origin`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Reviewed rule drafts are immutable';
  END IF;
END;

-- Source references are insert-only.
CREATE TRIGGER `SourceReference_prevent_update`
BEFORE UPDATE ON `SourceReference`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Source references are immutable';

CREATE TRIGGER `SourceReference_prevent_delete`
BEFORE DELETE ON `SourceReference`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Source references cannot be deleted';

-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED', 'WORK_ORDER_DRAFT_CHANGED', 'WORK_ORDER_SUBMITTED', 'WORK_ORDER_CORRECTED', 'WARRANTY_POLICY_CHANGED', 'SERVICE_PACKAGE_CHANGED', 'WARRANTY_CLAIM_CHANGED', 'SERVICE_COVERAGE_CHANGED', 'MODIFICATION_CHANGED') NOT NULL;

-- CreateTable
CREATE TABLE `WarrantyPolicy` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WarrantyPolicy_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WarrantyPolicyVersion` (
    `id` VARCHAR(30) NOT NULL,
    `policyId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `kind` ENUM('MANUFACTURER', 'POWERTRAIN', 'COMPONENT', 'EXTENDED', 'DEALER', 'OTHER') NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `provider` VARCHAR(120) NULL,
    `contractNumber` VARCHAR(60) NULL,
    `startsOn` DATE NULL,
    `endsOn` DATE NULL,
    `startOdometerKm` DECIMAL(10, 1) NULL,
    `endOdometerKm` DECIMAL(10, 1) NULL,
    `coverage` TEXT NULL,
    `exclusions` TEXT NULL,
    `confirmation` ENUM('CONFIRMED', 'UNCONFIRMED') NOT NULL,
    `confirmationNote` VARCHAR(300) NULL,
    `attachmentId` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `isVoided` BOOLEAN NOT NULL DEFAULT false,
    `reason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WarrantyPolicyVersion_attachmentId_idx`(`attachmentId`),
    UNIQUE INDEX `WarrantyPolicyVersion_policyId_versionNumber_key`(`policyId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `WarrantyPolicyVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `WarrantyPolicyVersion_edit_reason` CHECK (`versionNumber` = 1 OR `reason` IS NOT NULL),
    CONSTRAINT `WarrantyPolicyVersion_dates_ordered` CHECK (`startsOn` IS NULL OR `endsOn` IS NULL OR `endsOn` >= `startsOn`),
    CONSTRAINT `WarrantyPolicyVersion_odometer_valid` CHECK ((`startOdometerKm` IS NULL OR `startOdometerKm` >= 0) AND (`endOdometerKm` IS NULL OR `endOdometerKm` >= 0) AND (`startOdometerKm` IS NULL OR `endOdometerKm` IS NULL OR `endOdometerKm` >= `startOdometerKm`))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServicePackage` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ServicePackage_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServicePackageVersion` (
    `id` VARCHAR(30) NOT NULL,
    `packageId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `provider` VARCHAR(120) NULL,
    `purchasedOn` DATE NULL,
    `pricePaid` DECIMAL(12, 2) NULL,
    `validFrom` DATE NULL,
    `validUntil` DATE NULL,
    `mileageLimitKm` DECIMAL(10, 1) NULL,
    `confirmation` ENUM('CONFIRMED', 'UNCONFIRMED') NOT NULL,
    `attachmentId` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `isVoided` BOOLEAN NOT NULL DEFAULT false,
    `reason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ServicePackageVersion_attachmentId_idx`(`attachmentId`),
    UNIQUE INDEX `ServicePackageVersion_packageId_versionNumber_key`(`packageId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ServicePackageVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `ServicePackageVersion_edit_reason` CHECK (`versionNumber` = 1 OR `reason` IS NOT NULL),
    CONSTRAINT `ServicePackageVersion_dates_ordered` CHECK (`validFrom` IS NULL OR `validUntil` IS NULL OR `validUntil` >= `validFrom`),
    CONSTRAINT `ServicePackageVersion_amounts_nonnegative` CHECK ((`pricePaid` IS NULL OR `pricePaid` >= 0) AND (`mileageLimitKm` IS NULL OR `mileageLimitKm` >= 0))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServicePackageItem` (
    `id` VARCHAR(30) NOT NULL,
    `packageId` VARCHAR(30) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ServicePackageItem_packageId_name_key`(`packageId`, `name`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ServicePackageItem_quantity_range` CHECK (`quantity` BETWEEN 1 AND 999)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WarrantyClaim` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `policyId` VARCHAR(30) NULL,
    `serviceRecordId` VARCHAR(30) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WarrantyClaim_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    INDEX `WarrantyClaim_policyId_idx`(`policyId`),
    INDEX `WarrantyClaim_serviceRecordId_idx`(`serviceRecordId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `WarrantyClaimVersion` (
    `id` VARCHAR(30) NOT NULL,
    `claimId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `reportedOn` DATE NOT NULL,
    `issue` VARCHAR(500) NOT NULL,
    `status` ENUM('REPORTED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'WITHDRAWN') NOT NULL,
    `approvedAmount` DECIMAL(12, 2) NULL,
    `ownerPaid` DECIMAL(12, 2) NULL,
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `WarrantyClaimVersion_claimId_versionNumber_key`(`claimId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `WarrantyClaimVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `WarrantyClaimVersion_amounts_nonnegative` CHECK ((`approvedAmount` IS NULL OR `approvedAmount` >= 0) AND (`ownerPaid` IS NULL OR `ownerPaid` >= 0))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServiceCoverage` (
    `id` VARCHAR(30) NOT NULL,
    `serviceRecordId` VARCHAR(30) NOT NULL,
    `serviceItemId` VARCHAR(30) NULL,
    `kind` ENUM('PACKAGE', 'WARRANTY', 'CAMPAIGN', 'GOODWILL', 'OTHER_FREE') NOT NULL,
    `packageItemId` VARCHAR(30) NULL,
    `policyId` VARCHAR(30) NULL,
    `claimId` VARCHAR(30) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `estimatedValue` DECIMAL(12, 2) NULL,
    `notes` VARCHAR(300) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voidedAt` DATETIME(3) NULL,
    `voidedByUserId` VARCHAR(30) NULL,
    `voidReason` VARCHAR(500) NULL,

    INDEX `ServiceCoverage_serviceRecordId_createdAt_idx`(`serviceRecordId`, `createdAt`),
    INDEX `ServiceCoverage_serviceItemId_idx`(`serviceItemId`),
    INDEX `ServiceCoverage_packageItemId_idx`(`packageItemId`),
    INDEX `ServiceCoverage_policyId_idx`(`policyId`),
    INDEX `ServiceCoverage_claimId_idx`(`claimId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ServiceCoverage_quantity_range` CHECK (`quantity` BETWEEN 1 AND 99),
    CONSTRAINT `ServiceCoverage_value_nonnegative` CHECK (`estimatedValue` IS NULL OR `estimatedValue` >= 0),
    CONSTRAINT `ServiceCoverage_void_fields` CHECK ((`voidedAt` IS NULL AND `voidReason` IS NULL) OR (`voidedAt` IS NOT NULL AND `voidReason` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ModificationProject` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ModificationProject_vehicleId_createdAt_idx`(`vehicleId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ModificationProjectVersion` (
    `id` VARCHAR(30) NOT NULL,
    `projectId` VARCHAR(30) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `goal` TEXT NULL,
    `status` ENUM('IDEA', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'REVERTED', 'CANCELLED') NOT NULL,
    `budget` DECIMAL(12, 2) NULL,
    `candidates` JSON NOT NULL,
    `compliance` ENUM('UNKNOWN', 'TO_VERIFY', 'NO_IMPACT', 'AFFECTED') NOT NULL DEFAULT 'UNKNOWN',
    `complianceNote` VARCHAR(500) NULL,
    `warrantyImpact` ENUM('UNKNOWN', 'TO_VERIFY', 'NO_IMPACT', 'AFFECTED') NOT NULL DEFAULT 'UNKNOWN',
    `warrantyNote` VARCHAR(500) NULL,
    `notes` TEXT NULL,
    `reason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ModificationProjectVersion_projectId_versionNumber_key`(`projectId`, `versionNumber`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ModificationProjectVersion_versionNumber_positive` CHECK (`versionNumber` >= 1),
    CONSTRAINT `ModificationProjectVersion_edit_reason` CHECK (`versionNumber` = 1 OR `reason` IS NOT NULL),
    CONSTRAINT `ModificationProjectVersion_budget_nonnegative` CHECK (`budget` IS NULL OR `budget` >= 0)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ModificationLink` (
    `id` VARCHAR(30) NOT NULL,
    `projectId` VARCHAR(30) NOT NULL,
    `kind` ENUM('SERVICE_RECORD', 'INSTALLATION', 'PHOTO_BEFORE', 'PHOTO_AFTER', 'ATTACHMENT', 'MAINTENANCE_RULE', 'SPEC_CHANGE') NOT NULL,
    `serviceRecordId` VARCHAR(30) NULL,
    `installationId` VARCHAR(30) NULL,
    `attachmentId` VARCHAR(30) NULL,
    `ruleId` VARCHAR(30) NULL,
    `specVersionId` VARCHAR(30) NULL,
    `note` VARCHAR(300) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voidedAt` DATETIME(3) NULL,
    `voidedByUserId` VARCHAR(30) NULL,
    `voidReason` VARCHAR(500) NULL,

    INDEX `ModificationLink_projectId_createdAt_idx`(`projectId`, `createdAt`),
    INDEX `ModificationLink_serviceRecordId_idx`(`serviceRecordId`),
    INDEX `ModificationLink_installationId_idx`(`installationId`),
    INDEX `ModificationLink_attachmentId_idx`(`attachmentId`),
    INDEX `ModificationLink_ruleId_idx`(`ruleId`),
    INDEX `ModificationLink_specVersionId_idx`(`specVersionId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `ModificationLink_void_fields` CHECK ((`voidedAt` IS NULL AND `voidReason` IS NULL) OR (`voidedAt` IS NOT NULL AND `voidReason` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `WarrantyPolicy` ADD CONSTRAINT `WarrantyPolicy_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyPolicy` ADD CONSTRAINT `WarrantyPolicy_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyPolicyVersion` ADD CONSTRAINT `WarrantyPolicyVersion_policyId_fkey` FOREIGN KEY (`policyId`) REFERENCES `WarrantyPolicy`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyPolicyVersion` ADD CONSTRAINT `WarrantyPolicyVersion_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyPolicyVersion` ADD CONSTRAINT `WarrantyPolicyVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackage` ADD CONSTRAINT `ServicePackage_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackage` ADD CONSTRAINT `ServicePackage_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackageVersion` ADD CONSTRAINT `ServicePackageVersion_packageId_fkey` FOREIGN KEY (`packageId`) REFERENCES `ServicePackage`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackageVersion` ADD CONSTRAINT `ServicePackageVersion_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackageVersion` ADD CONSTRAINT `ServicePackageVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicePackageItem` ADD CONSTRAINT `ServicePackageItem_packageId_fkey` FOREIGN KEY (`packageId`) REFERENCES `ServicePackage`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaim` ADD CONSTRAINT `WarrantyClaim_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaim` ADD CONSTRAINT `WarrantyClaim_policyId_fkey` FOREIGN KEY (`policyId`) REFERENCES `WarrantyPolicy`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaim` ADD CONSTRAINT `WarrantyClaim_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaim` ADD CONSTRAINT `WarrantyClaim_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaimVersion` ADD CONSTRAINT `WarrantyClaimVersion_claimId_fkey` FOREIGN KEY (`claimId`) REFERENCES `WarrantyClaim`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `WarrantyClaimVersion` ADD CONSTRAINT `WarrantyClaimVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_serviceItemId_fkey` FOREIGN KEY (`serviceItemId`) REFERENCES `ServiceItem`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_packageItemId_fkey` FOREIGN KEY (`packageItemId`) REFERENCES `ServicePackageItem`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_policyId_fkey` FOREIGN KEY (`policyId`) REFERENCES `WarrantyPolicy`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_claimId_fkey` FOREIGN KEY (`claimId`) REFERENCES `WarrantyClaim`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServiceCoverage` ADD CONSTRAINT `ServiceCoverage_voidedByUserId_fkey` FOREIGN KEY (`voidedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationProject` ADD CONSTRAINT `ModificationProject_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationProject` ADD CONSTRAINT `ModificationProject_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationProjectVersion` ADD CONSTRAINT `ModificationProjectVersion_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `ModificationProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationProjectVersion` ADD CONSTRAINT `ModificationProjectVersion_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `ModificationProject`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_serviceRecordId_fkey` FOREIGN KEY (`serviceRecordId`) REFERENCES `ServiceRecord`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_installationId_fkey` FOREIGN KEY (`installationId`) REFERENCES `PartInstallation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_attachmentId_fkey` FOREIGN KEY (`attachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_ruleId_fkey` FOREIGN KEY (`ruleId`) REFERENCES `MaintenanceRule`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_specVersionId_fkey` FOREIGN KEY (`specVersionId`) REFERENCES `VehicleSpecificationVersion`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ModificationLink` ADD CONSTRAINT `ModificationLink_voidedByUserId_fkey` FOREIGN KEY (`voidedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guards (M9). Headers, versions and package entitlements never change or go
-- away; edits append a version. Coverage notes and modification links may
-- only be voided once, with a reason.

CREATE TRIGGER `WarrantyPolicy_prevent_update`
BEFORE UPDATE ON `WarrantyPolicy`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranties cannot be updated';

CREATE TRIGGER `WarrantyPolicy_prevent_delete`
BEFORE DELETE ON `WarrantyPolicy`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranties cannot be deleted';

CREATE TRIGGER `WarrantyPolicyVersion_prevent_update`
BEFORE UPDATE ON `WarrantyPolicyVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty versions cannot be updated';

CREATE TRIGGER `WarrantyPolicyVersion_prevent_delete`
BEFORE DELETE ON `WarrantyPolicyVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty versions cannot be deleted';

CREATE TRIGGER `ServicePackage_prevent_update`
BEFORE UPDATE ON `ServicePackage`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service packages cannot be updated';

CREATE TRIGGER `ServicePackage_prevent_delete`
BEFORE DELETE ON `ServicePackage`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service packages cannot be deleted';

CREATE TRIGGER `ServicePackageVersion_prevent_update`
BEFORE UPDATE ON `ServicePackageVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service package versions cannot be updated';

CREATE TRIGGER `ServicePackageVersion_prevent_delete`
BEFORE DELETE ON `ServicePackageVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Service package versions cannot be deleted';

CREATE TRIGGER `ServicePackageItem_prevent_update`
BEFORE UPDATE ON `ServicePackageItem`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Package entitlements cannot be updated';

CREATE TRIGGER `ServicePackageItem_prevent_delete`
BEFORE DELETE ON `ServicePackageItem`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Package entitlements cannot be deleted';

CREATE TRIGGER `WarrantyClaim_prevent_update`
BEFORE UPDATE ON `WarrantyClaim`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty claims cannot be updated';

CREATE TRIGGER `WarrantyClaim_prevent_delete`
BEFORE DELETE ON `WarrantyClaim`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty claims cannot be deleted';

CREATE TRIGGER `WarrantyClaimVersion_prevent_update`
BEFORE UPDATE ON `WarrantyClaimVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty claim versions cannot be updated';

CREATE TRIGGER `WarrantyClaimVersion_prevent_delete`
BEFORE DELETE ON `WarrantyClaimVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Warranty claim versions cannot be deleted';

CREATE TRIGGER `ModificationProject_prevent_update`
BEFORE UPDATE ON `ModificationProject`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Modification projects cannot be updated';

CREATE TRIGGER `ModificationProject_prevent_delete`
BEFORE DELETE ON `ModificationProject`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Modification projects cannot be deleted';

CREATE TRIGGER `ModificationProjectVersion_prevent_update`
BEFORE UPDATE ON `ModificationProjectVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Modification versions cannot be updated';

CREATE TRIGGER `ModificationProjectVersion_prevent_delete`
BEFORE DELETE ON `ModificationProjectVersion`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Modification versions cannot be deleted';

-- Foreign-key columns cannot appear in CHECK constraints, so the target that
-- matches the kind is checked on insert.
CREATE TRIGGER `ServiceCoverage_guard_insert`
BEFORE INSERT ON `ServiceCoverage`
FOR EACH ROW
BEGIN
  IF (NEW.`kind` = 'PACKAGE') <> (NEW.`packageItemId` IS NOT NULL)
    OR (NEW.`kind` <> 'WARRANTY' AND (NEW.`policyId` IS NOT NULL OR NEW.`claimId` IS NOT NULL))
    OR (NEW.`kind` = 'WARRANTY' AND NEW.`policyId` IS NULL AND NEW.`claimId` IS NULL)
    OR (NEW.`kind` <> 'PACKAGE' AND NEW.`quantity` <> 1)
    OR NEW.`voidedAt` IS NOT NULL OR NEW.`voidedByUserId` IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A coverage needs the target of its kind and starts unvoided';
  END IF;
END;

CREATE TRIGGER `ServiceCoverage_guard_update`
BEFORE UPDATE ON `ServiceCoverage`
FOR EACH ROW
BEGIN
  IF OLD.`voidedAt` IS NOT NULL
    OR NEW.`voidedAt` IS NULL
    OR NEW.`voidedByUserId` IS NULL
    OR NOT (NEW.`serviceRecordId` <=> OLD.`serviceRecordId`)
    OR NOT (NEW.`serviceItemId` <=> OLD.`serviceItemId`)
    OR NOT (NEW.`kind` <=> OLD.`kind`)
    OR NOT (NEW.`packageItemId` <=> OLD.`packageItemId`)
    OR NOT (NEW.`policyId` <=> OLD.`policyId`)
    OR NOT (NEW.`claimId` <=> OLD.`claimId`)
    OR NOT (NEW.`quantity` <=> OLD.`quantity`)
    OR NOT (NEW.`estimatedValue` <=> OLD.`estimatedValue`)
    OR NOT (NEW.`notes` <=> OLD.`notes`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A coverage may only be voided once';
  END IF;
END;

CREATE TRIGGER `ServiceCoverage_prevent_delete`
BEFORE DELETE ON `ServiceCoverage`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Coverages cannot be deleted';

CREATE TRIGGER `ModificationLink_guard_insert`
BEFORE INSERT ON `ModificationLink`
FOR EACH ROW
BEGIN
  IF (NEW.`kind` = 'SERVICE_RECORD') <> (NEW.`serviceRecordId` IS NOT NULL)
    OR (NEW.`kind` = 'INSTALLATION') <> (NEW.`installationId` IS NOT NULL)
    OR (NEW.`kind` IN ('PHOTO_BEFORE', 'PHOTO_AFTER', 'ATTACHMENT')) <> (NEW.`attachmentId` IS NOT NULL)
    OR (NEW.`kind` = 'MAINTENANCE_RULE') <> (NEW.`ruleId` IS NOT NULL)
    OR (NEW.`kind` = 'SPEC_CHANGE') <> (NEW.`specVersionId` IS NOT NULL)
    OR NEW.`voidedAt` IS NOT NULL OR NEW.`voidedByUserId` IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A modification link needs exactly the target of its kind';
  END IF;
END;

CREATE TRIGGER `ModificationLink_guard_update`
BEFORE UPDATE ON `ModificationLink`
FOR EACH ROW
BEGIN
  IF OLD.`voidedAt` IS NOT NULL
    OR NEW.`voidedAt` IS NULL
    OR NEW.`voidedByUserId` IS NULL
    OR NOT (NEW.`projectId` <=> OLD.`projectId`)
    OR NOT (NEW.`kind` <=> OLD.`kind`)
    OR NOT (NEW.`serviceRecordId` <=> OLD.`serviceRecordId`)
    OR NOT (NEW.`installationId` <=> OLD.`installationId`)
    OR NOT (NEW.`attachmentId` <=> OLD.`attachmentId`)
    OR NOT (NEW.`ruleId` <=> OLD.`ruleId`)
    OR NOT (NEW.`specVersionId` <=> OLD.`specVersionId`)
    OR NOT (NEW.`note` <=> OLD.`note`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A modification link may only be voided once';
  END IF;
END;

CREATE TRIGGER `ModificationLink_prevent_delete`
BEFORE DELETE ON `ModificationLink`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Modification links cannot be deleted';

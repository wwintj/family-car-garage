-- AlterTable
ALTER TABLE `AuditLog` MODIFY `action` ENUM('LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'SUPER_ADMIN_BOOTSTRAPPED', 'SESSION_REVOKED', 'USER_CREATED', 'USER_UPDATED', 'USER_STATUS_CHANGED', 'USER_PASSWORD_RESET', 'VEHICLE_CREATED', 'VEHICLE_UPDATED', 'VEHICLE_STATUS_CHANGED', 'VEHICLE_ACCESS_GRANTED', 'VEHICLE_ACCESS_REVOKED', 'ENERGY_RECORD_CREATED', 'ENERGY_RECORD_CORRECTED', 'SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED', 'SERVICE_ITEM_CREATED', 'SERVICE_ITEM_CORRECTED', 'VEHICLE_SPEC_CHANGED', 'VEHICLE_OBSERVATION_CREATED', 'VEHICLE_OBSERVATION_CORRECTED', 'AI_SETTINGS_CHANGED', 'AI_PROVIDER_CHANGED', 'AI_MODEL_CHANGED', 'AI_ROUTE_CHANGED', 'ATTACHMENT_UPLOADED', 'ATTACHMENT_DOWNLOADED', 'ATTACHMENT_ARCHIVED', 'DOCUMENT_CHANGED', 'DOCUMENT_VERSION_ADDED', 'RULE_DRAFT_CHANGED', 'RULE_DRAFT_REVIEWED', 'MAINTENANCE_RULE_CHANGED', 'MAINTENANCE_EVENT_CREATED', 'MAINTENANCE_EVENT_CORRECTED', 'MAINTENANCE_CBS_RECORDED', 'MAINTENANCE_EVENTS_IMPORTED', 'REMINDER_JOB_TRIGGERED', 'PART_CHANGED', 'PART_COMPATIBILITY_SET', 'PART_PURCHASE_CREATED', 'PART_PURCHASE_VOIDED', 'INVENTORY_OPERATION_RECORDED', 'INVENTORY_OPERATION_REVERSED', 'PART_INSTALLATION_CHANGED', 'PART_SHOPPING_LIST_CHANGED') NOT NULL;

-- CreateTable
CREATE TABLE `Part` (
    `id` VARCHAR(30) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `category` ENUM('PART', 'CONSUMABLE', 'FLUID', 'ACCESSORY', 'TOOL', 'OTHER') NOT NULL,
    `brand` VARCHAR(80) NULL,
    `oemNumber` VARCHAR(80) NULL,
    `manufacturerNumber` VARCHAR(80) NULL,
    `specification` VARCHAR(300) NULL,
    `stockUnit` VARCHAR(20) NOT NULL,
    `quality` ENUM('GENUINE', 'OEM', 'AFTERMARKET', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    `lowStockThreshold` DECIMAL(12, 3) NULL,
    `notes` TEXT NULL,
    `isArchived` BOOLEAN NOT NULL DEFAULT false,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Part_isArchived_name_idx`(`isArchived`, `name`),
    INDEX `Part_oemNumber_idx`(`oemNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartCompatibility` (
    `id` VARCHAR(30) NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `status` ENUM('CONFIRMED', 'UNCONFIRMED', 'INCOMPATIBLE') NOT NULL,
    `evidence` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PartCompatibility_partId_vehicleId_createdAt_idx`(`partId`, `vehicleId`, `createdAt`),
    INDEX `PartCompatibility_vehicleId_idx`(`vehicleId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartPurchase` (
    `id` VARCHAR(30) NOT NULL,
    `idempotencyKey` CHAR(36) NOT NULL,
    `requestHash` CHAR(64) NOT NULL,
    `channel` ENUM('TAOBAO', 'TMALL', 'JD', 'XIANYU', 'PINDUODUO', 'ALIBABA_1688', 'DEALER_4S', 'PARTS_MARKET', 'OTHER') NOT NULL,
    `channelName` VARCHAR(40) NULL,
    `orderNumber` VARCHAR(80) NULL,
    `productUrl` VARCHAR(2048) NULL,
    `shareCode` VARCHAR(500) NULL,
    `sellerName` VARCHAR(120) NULL,
    `purchasedOn` DATE NOT NULL,
    `paidOn` DATE NULL,
    `shippingFee` DECIMAL(12, 2) NULL,
    `condition` ENUM('NEW', 'USED', 'DISMANTLED', 'REFURBISHED') NOT NULL,
    `warrantyNote` VARCHAR(300) NULL,
    `notes` TEXT NULL,
    `vehicleId` VARCHAR(30) NULL,
    `voucherAttachmentId` VARCHAR(30) NULL,
    `status` ENUM('ACTIVE', 'VOIDED') NOT NULL DEFAULT 'ACTIVE',
    `voidedAt` DATETIME(3) NULL,
    `voidedByUserId` VARCHAR(30) NULL,
    `voidReason` VARCHAR(500) NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PartPurchase_idempotencyKey_key`(`idempotencyKey`),
    INDEX `PartPurchase_purchasedOn_idx`(`purchasedOn`),
    INDEX `PartPurchase_status_purchasedOn_idx`(`status`, `purchasedOn`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartPurchaseLine` (
    `id` VARCHAR(30) NOT NULL,
    `purchaseId` VARCHAR(30) NOT NULL,
    `lineNumber` INTEGER NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `purchaseQuantity` DECIMAL(12, 3) NOT NULL,
    `purchaseUnit` VARCHAR(20) NOT NULL,
    `unitsPerPurchaseUnit` DECIMAL(12, 4) NOT NULL,
    `stockQuantity` DECIMAL(12, 3) NOT NULL,
    `lineTotal` DECIMAL(12, 2) NOT NULL,
    `unitCost` DECIMAL(14, 4) NOT NULL,

    INDEX `PartPurchaseLine_partId_idx`(`partId`),
    UNIQUE INDEX `PartPurchaseLine_purchaseId_lineNumber_key`(`purchaseId`, `lineNumber`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InventoryBatch` (
    `id` VARCHAR(30) NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `purchaseLineId` VARCHAR(30) NULL,
    `receivedOn` DATE NOT NULL,
    `quantityReceived` DECIMAL(12, 3) NOT NULL,
    `onHand` DECIMAL(12, 3) NOT NULL,
    `unitCost` DECIMAL(14, 4) NULL,
    `condition` ENUM('NEW', 'USED', 'DISMANTLED', 'REFURBISHED') NOT NULL,
    `location` VARCHAR(80) NULL,
    `openedOn` DATE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `InventoryBatch_purchaseLineId_key`(`purchaseLineId`),
    INDEX `InventoryBatch_partId_receivedOn_idx`(`partId`, `receivedOn`),
    PRIMARY KEY (`id`),
    CONSTRAINT `InventoryBatch_onHand_nonnegative` CHECK (`onHand` >= 0),
    CONSTRAINT `InventoryBatch_quantityReceived_nonnegative` CHECK (`quantityReceived` >= 0)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InventoryOperation` (
    `id` VARCHAR(30) NOT NULL,
    `idempotencyKey` CHAR(36) NOT NULL,
    `requestHash` CHAR(64) NOT NULL,
    `kind` ENUM('RECEIVE', 'OPENING', 'ISSUE', 'RETURN_FROM_USE', 'RETURN_TO_SELLER', 'SCRAP', 'COUNT_ADJUST', 'OPEN_PACKAGE', 'VOID_PURCHASE', 'REVERSAL') NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NULL,
    `purchaseId` VARCHAR(30) NULL,
    `sourceOperationId` VARCHAR(30) NULL,
    `reversesOperationId` VARCHAR(30) NULL,
    `occurredOn` DATE NOT NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `refundAmount` DECIMAL(12, 2) NULL,
    `reason` VARCHAR(500) NULL,
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `InventoryOperation_idempotencyKey_key`(`idempotencyKey`),
    UNIQUE INDEX `InventoryOperation_reversesOperationId_key`(`reversesOperationId`),
    INDEX `InventoryOperation_partId_createdAt_idx`(`partId`, `createdAt`),
    INDEX `InventoryOperation_vehicleId_occurredOn_idx`(`vehicleId`, `occurredOn`),
    INDEX `InventoryOperation_sourceOperationId_idx`(`sourceOperationId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `InventoryMovement` (
    `id` VARCHAR(30) NOT NULL,
    `operationId` VARCHAR(30) NOT NULL,
    `batchId` VARCHAR(30) NOT NULL,
    `quantityDelta` DECIMAL(12, 3) NOT NULL,
    `unitCost` DECIMAL(14, 4) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `InventoryMovement_operationId_idx`(`operationId`),
    INDEX `InventoryMovement_batchId_createdAt_idx`(`batchId`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartInstallation` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `partId` VARCHAR(30) NOT NULL,
    `action` ENUM('INSTALL', 'REMOVE') NOT NULL,
    `performedOn` DATE NOT NULL,
    `odometerKm` DECIMAL(10, 1) NULL,
    `position` VARCHAR(80) NULL,
    `operationId` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voidedAt` DATETIME(3) NULL,
    `voidedByUserId` VARCHAR(30) NULL,
    `voidReason` VARCHAR(500) NULL,

    INDEX `PartInstallation_vehicleId_performedOn_idx`(`vehicleId`, `performedOn`),
    INDEX `PartInstallation_partId_performedOn_idx`(`partId`, `performedOn`),
    INDEX `PartInstallation_operationId_idx`(`operationId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PartShoppingItem` (
    `id` VARCHAR(30) NOT NULL,
    `partId` VARCHAR(30) NULL,
    `name` VARCHAR(120) NOT NULL,
    `quantity` DECIMAL(12, 3) NULL,
    `notes` VARCHAR(500) NULL,
    `status` ENUM('OPEN', 'PURCHASED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `createdByUserId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closedAt` DATETIME(3) NULL,
    `closedByUserId` VARCHAR(30) NULL,

    INDEX `PartShoppingItem_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Part` ADD CONSTRAINT `Part_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartCompatibility` ADD CONSTRAINT `PartCompatibility_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartCompatibility` ADD CONSTRAINT `PartCompatibility_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartCompatibility` ADD CONSTRAINT `PartCompatibility_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_voucherAttachmentId_fkey` FOREIGN KEY (`voucherAttachmentId`) REFERENCES `Attachment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchase` ADD CONSTRAINT `PartPurchase_voidedByUserId_fkey` FOREIGN KEY (`voidedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchaseLine` ADD CONSTRAINT `PartPurchaseLine_purchaseId_fkey` FOREIGN KEY (`purchaseId`) REFERENCES `PartPurchase`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartPurchaseLine` ADD CONSTRAINT `PartPurchaseLine_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryBatch` ADD CONSTRAINT `InventoryBatch_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryBatch` ADD CONSTRAINT `InventoryBatch_purchaseLineId_fkey` FOREIGN KEY (`purchaseLineId`) REFERENCES `PartPurchaseLine`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_purchaseId_fkey` FOREIGN KEY (`purchaseId`) REFERENCES `PartPurchase`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_sourceOperationId_fkey` FOREIGN KEY (`sourceOperationId`) REFERENCES `InventoryOperation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_reversesOperationId_fkey` FOREIGN KEY (`reversesOperationId`) REFERENCES `InventoryOperation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryOperation` ADD CONSTRAINT `InventoryOperation_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryMovement` ADD CONSTRAINT `InventoryMovement_operationId_fkey` FOREIGN KEY (`operationId`) REFERENCES `InventoryOperation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `InventoryMovement` ADD CONSTRAINT `InventoryMovement_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `InventoryBatch`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartInstallation` ADD CONSTRAINT `PartInstallation_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartInstallation` ADD CONSTRAINT `PartInstallation_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartInstallation` ADD CONSTRAINT `PartInstallation_operationId_fkey` FOREIGN KEY (`operationId`) REFERENCES `InventoryOperation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartInstallation` ADD CONSTRAINT `PartInstallation_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartInstallation` ADD CONSTRAINT `PartInstallation_voidedByUserId_fkey` FOREIGN KEY (`voidedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartShoppingItem` ADD CONSTRAINT `PartShoppingItem_partId_fkey` FOREIGN KEY (`partId`) REFERENCES `Part`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartShoppingItem` ADD CONSTRAINT `PartShoppingItem_createdByUserId_fkey` FOREIGN KEY (`createdByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PartShoppingItem` ADD CONSTRAINT `PartShoppingItem_closedByUserId_fkey` FOREIGN KEY (`closedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Append-only guards (M7). Stock history is never rewritten: corrections add
-- compensating operations.
CREATE TRIGGER `Part_prevent_delete`
BEFORE DELETE ON `Part`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Parts cannot be deleted';

CREATE TRIGGER `PartCompatibility_prevent_update`
BEFORE UPDATE ON `PartCompatibility`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part compatibility records are append-only';

CREATE TRIGGER `PartCompatibility_prevent_delete`
BEFORE DELETE ON `PartCompatibility`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part compatibility records are append-only';

CREATE TRIGGER `PartPurchase_prevent_delete`
BEFORE DELETE ON `PartPurchase`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part purchases cannot be deleted';

CREATE TRIGGER `PartPurchase_guard_update`
BEFORE UPDATE ON `PartPurchase`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`idempotencyKey` <=> OLD.`idempotencyKey`)
    OR NOT (NEW.`requestHash` <=> OLD.`requestHash`)
    OR NOT (NEW.`channel` <=> OLD.`channel`)
    OR NOT (NEW.`channelName` <=> OLD.`channelName`)
    OR NOT (NEW.`orderNumber` <=> OLD.`orderNumber`)
    OR NOT (NEW.`productUrl` <=> OLD.`productUrl`)
    OR NOT (NEW.`shareCode` <=> OLD.`shareCode`)
    OR NOT (NEW.`sellerName` <=> OLD.`sellerName`)
    OR NOT (NEW.`purchasedOn` <=> OLD.`purchasedOn`)
    OR NOT (NEW.`paidOn` <=> OLD.`paidOn`)
    OR NOT (NEW.`shippingFee` <=> OLD.`shippingFee`)
    OR NOT (NEW.`condition` <=> OLD.`condition`)
    OR NOT (NEW.`warrantyNote` <=> OLD.`warrantyNote`)
    OR NOT (NEW.`notes` <=> OLD.`notes`)
    OR NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`voucherAttachmentId` <=> OLD.`voucherAttachmentId`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR OLD.`status` <> 'ACTIVE'
    OR NEW.`status` <> 'VOIDED'
    OR NEW.`voidedAt` IS NULL
    OR NEW.`voidedByUserId` IS NULL
    OR NEW.`voidReason` IS NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A part purchase can only be voided once';
  END IF;
END;

CREATE TRIGGER `PartPurchaseLine_prevent_update`
BEFORE UPDATE ON `PartPurchaseLine`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part purchase lines are immutable';

CREATE TRIGGER `PartPurchaseLine_prevent_delete`
BEFORE DELETE ON `PartPurchaseLine`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part purchase lines are immutable';

CREATE TRIGGER `InventoryBatch_prevent_delete`
BEFORE DELETE ON `InventoryBatch`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Inventory batches cannot be deleted';

CREATE TRIGGER `InventoryBatch_guard_update`
BEFORE UPDATE ON `InventoryBatch`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`partId` <=> OLD.`partId`)
    OR NOT (NEW.`purchaseLineId` <=> OLD.`purchaseLineId`)
    OR NOT (NEW.`receivedOn` <=> OLD.`receivedOn`)
    OR NOT (NEW.`quantityReceived` <=> OLD.`quantityReceived`)
    OR NOT (NEW.`unitCost` <=> OLD.`unitCost`)
    OR NOT (NEW.`condition` <=> OLD.`condition`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR (OLD.`openedOn` IS NOT NULL AND NOT (NEW.`openedOn` <=> OLD.`openedOn`)) THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Only stock on hand, location and a one-time opened date may change';
  END IF;
END;

CREATE TRIGGER `InventoryOperation_prevent_update`
BEFORE UPDATE ON `InventoryOperation`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Inventory operations are immutable';

CREATE TRIGGER `InventoryOperation_prevent_delete`
BEFORE DELETE ON `InventoryOperation`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Inventory operations are immutable';

CREATE TRIGGER `InventoryMovement_prevent_update`
BEFORE UPDATE ON `InventoryMovement`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Inventory movements are immutable';

CREATE TRIGGER `InventoryMovement_prevent_delete`
BEFORE DELETE ON `InventoryMovement`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Inventory movements are immutable';

CREATE TRIGGER `PartInstallation_prevent_delete`
BEFORE DELETE ON `PartInstallation`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Part installations cannot be deleted';

CREATE TRIGGER `PartInstallation_guard_update`
BEFORE UPDATE ON `PartInstallation`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`vehicleId` <=> OLD.`vehicleId`)
    OR NOT (NEW.`partId` <=> OLD.`partId`)
    OR NOT (NEW.`action` <=> OLD.`action`)
    OR NOT (NEW.`performedOn` <=> OLD.`performedOn`)
    OR NOT (NEW.`odometerKm` <=> OLD.`odometerKm`)
    OR NOT (NEW.`position` <=> OLD.`position`)
    OR NOT (NEW.`operationId` <=> OLD.`operationId`)
    OR NOT (NEW.`notes` <=> OLD.`notes`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR OLD.`voidedAt` IS NOT NULL
    OR NEW.`voidedAt` IS NULL
    OR NEW.`voidedByUserId` IS NULL
    OR NEW.`voidReason` IS NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A part installation can only be voided once';
  END IF;
END;

CREATE TRIGGER `PartShoppingItem_prevent_delete`
BEFORE DELETE ON `PartShoppingItem`
FOR EACH ROW
SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'Shopping list items cannot be deleted';

CREATE TRIGGER `PartShoppingItem_guard_update`
BEFORE UPDATE ON `PartShoppingItem`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`partId` <=> OLD.`partId`)
    OR NOT (NEW.`name` <=> OLD.`name`)
    OR NOT (NEW.`quantity` <=> OLD.`quantity`)
    OR NOT (NEW.`notes` <=> OLD.`notes`)
    OR NOT (NEW.`createdByUserId` <=> OLD.`createdByUserId`)
    OR NOT (NEW.`createdAt` <=> OLD.`createdAt`)
    OR OLD.`status` <> 'OPEN'
    OR NEW.`status` = 'OPEN'
    OR NEW.`closedAt` IS NULL
    OR NEW.`closedByUserId` IS NULL THEN
    SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'A shopping list item can only be closed once';
  END IF;
END;

-- ExtendAuditAction
ALTER TABLE `AuditLog`
MODIFY `action` ENUM(
    'LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'LOGOUT',
    'PASSWORD_CHANGED',
    'SUPER_ADMIN_BOOTSTRAPPED',
    'SESSION_REVOKED',
    'USER_CREATED',
    'USER_UPDATED',
    'USER_STATUS_CHANGED',
    'USER_PASSWORD_RESET',
    'VEHICLE_CREATED',
    'VEHICLE_UPDATED',
    'VEHICLE_STATUS_CHANGED',
    'VEHICLE_ACCESS_GRANTED',
    'VEHICLE_ACCESS_REVOKED'
) NOT NULL;

-- CreateTable
CREATE TABLE `Vehicle` (
    `id` VARCHAR(30) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `brand` VARCHAR(80) NOT NULL,
    `model` VARCHAR(100) NOT NULL,
    `modelYear` INTEGER NULL,
    `licensePlate` VARCHAR(32) NULL,
    `vin` CHAR(17) NULL,
    `powertrain` ENUM('GASOLINE', 'DIESEL', 'BATTERY_ELECTRIC', 'PLUG_IN_HYBRID', 'HYBRID', 'RANGE_EXTENDED') NOT NULL,
    `color` VARCHAR(50) NULL,
    `purchaseDate` DATE NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `archivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Vehicle_licensePlate_key`(`licensePlate`),
    UNIQUE INDEX `Vehicle_vin_key`(`vin`),
    INDEX `Vehicle_status_idx`(`status`),
    INDEX `Vehicle_brand_model_idx`(`brand`, `model`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `VehicleAccess` (
    `id` VARCHAR(30) NOT NULL,
    `vehicleId` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `VehicleAccess_vehicleId_userId_key`(`vehicleId`, `userId`),
    INDEX `VehicleAccess_userId_vehicleId_idx`(`userId`, `vehicleId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `VehicleAccess` ADD CONSTRAINT `VehicleAccess_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `Vehicle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `VehicleAccess` ADD CONSTRAINT `VehicleAccess_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

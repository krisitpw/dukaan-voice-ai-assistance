-- Standalone MySQL/MariaDB schema v1. Additive only; no DROP or TRUNCATE.

CREATE TABLE IF NOT EXISTS `dukaan_users` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `name` varchar(120) NOT NULL,
  `email` varchar(254) NOT NULL UNIQUE,
  `shop` varchar(128),
  `role` varchar(20) NOT NULL,
  `language` varchar(10) NOT NULL,
  `phone` varchar(20),
  `firebaseUid` varchar(128) UNIQUE,
  `active` boolean NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_superadmins` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `name` varchar(120) NOT NULL,
  `email` varchar(254) NOT NULL UNIQUE,
  `active` boolean NOT NULL,
  `canReadBusinessRecords` boolean NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_shops` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `name` varchar(160) NOT NULL,
  `owner` varchar(128) NOT NULL,
  `status` varchar(20) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `businessType` varchar(20) NOT NULL,
  `address` text,
  `gstin` varchar(20),
  `invoicePrefix` varchar(12) NOT NULL,
  `cloudSyncEnabled` boolean NOT NULL,
  `lastSyncedAt` datetime(3),
  FOREIGN KEY (`owner`) REFERENCES `dukaan_users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_products` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `name` varchar(180) NOT NULL,
  `sku` varchar(80) NOT NULL,
  `category` varchar(80),
  `unit` varchar(20) NOT NULL,
  `salePrice` decimal(18,4) NOT NULL,
  `purchasePrice` decimal(18,4),
  `stock` decimal(18,4) NOT NULL CHECK (`stock` >= 0),
  `lowStockAt` decimal(18,4) NOT NULL,
  `barcode` varchar(64),
  `active` boolean NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  UNIQUE KEY `shop_sku` (`shop`, `sku`),
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_customers` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `name` varchar(140) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `address` text,
  `openingBalance` decimal(18,4) NOT NULL,
  `notes` text,
  `whatsappOptIn` boolean NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_bills` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `invoiceNumber` varchar(40) NOT NULL,
  `customer` varchar(128),
  `customerName` varchar(140),
  `subtotal` decimal(18,4) NOT NULL,
  `discount` decimal(18,4) NOT NULL,
  `total` decimal(18,4) NOT NULL,
  `balanceDue` decimal(18,4) NOT NULL,
  `initialPaid` decimal(18,4) NOT NULL,
  `paymentMethod` varchar(20) NOT NULL,
  `paymentStatus` varchar(20) NOT NULL,
  `notes` text,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  UNIQUE KEY `shop_invoice` (`shop`, `invoiceNumber`),
  FOREIGN KEY (`customer`) REFERENCES `dukaan_customers` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_bill_items` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `bill` varchar(128) NOT NULL,
  `product` varchar(128),
  `position` int NOT NULL,
  `name` varchar(180) NOT NULL,
  `quantity` decimal(18,4) NOT NULL CHECK (`quantity` > 0),
  `unit` varchar(20) NOT NULL,
  `unitPrice` decimal(18,4) NOT NULL,
  `discount` decimal(18,4) NOT NULL,
  `total` decimal(18,4) NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  INDEX `bill_position` (`bill`, `position`),
  FOREIGN KEY (`bill`) REFERENCES `dukaan_bills` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`product`) REFERENCES `dukaan_products` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_expenses` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `description` varchar(180) NOT NULL,
  `amount` decimal(18,4) NOT NULL,
  `category` varchar(20) NOT NULL,
  `expenseDate` datetime(3) NOT NULL,
  `paymentMethod` varchar(20) NOT NULL,
  `notes` text,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_payments` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `customer` varchar(128) NOT NULL,
  `bill` varchar(128),
  `amount` decimal(18,4) NOT NULL,
  `method` varchar(20) NOT NULL,
  `direction` varchar(20) NOT NULL,
  `reference` varchar(120),
  `paidAt` datetime(3) NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`customer`) REFERENCES `dukaan_customers` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bill`) REFERENCES `dukaan_bills` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_inventory_movements` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `product` varchar(128) NOT NULL,
  `quantity` decimal(18,4) NOT NULL,
  `type` varchar(20) NOT NULL,
  `bill` varchar(128),
  `reason` varchar(240) NOT NULL,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`product`) REFERENCES `dukaan_products` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bill`) REFERENCES `dukaan_bills` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_plans` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `name` varchar(100) NOT NULL,
  `code` varchar(60) NOT NULL UNIQUE,
  `price` decimal(18,4) NOT NULL,
  `currency` varchar(3) NOT NULL,
  `billingCycle` varchar(20) NOT NULL,
  `durationDays` int NOT NULL,
  `voiceMinutes` decimal(18,4) NOT NULL,
  `aiRequests` int NOT NULL,
  `maxUsers` int NOT NULL,
  `maxShops` int NOT NULL,
  `maxProducts` int NOT NULL,
  `maxBills` int NOT NULL,
  `whatsappEnabled` boolean NOT NULL,
  `reportsEnabled` boolean NOT NULL,
  `active` boolean NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_subscriptions` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `plan` varchar(128) NOT NULL,
  `status` varchar(20) NOT NULL,
  `startsAt` datetime(3) NOT NULL,
  `endsAt` datetime(3) NOT NULL,
  `paymentStatus` varchar(20) NOT NULL,
  `amountPaid` decimal(18,4) NOT NULL,
  `paymentReference` varchar(180),
  `activatedBy` varchar(128),
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  INDEX `shop_status_end` (`shop`, `status`, `endsAt`),
  FOREIGN KEY (`plan`) REFERENCES `dukaan_plans` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`activatedBy`) REFERENCES `dukaan_superadmins` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_platform_integrations` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `provider` varchar(30) NOT NULL,
  `capability` varchar(20) NOT NULL,
  `model` varchar(120) NOT NULL,
  `enabled` boolean NOT NULL,
  `isDefault` boolean NOT NULL,
  `lastTestedAt` datetime(3),
  `lastStatus` varchar(20) NOT NULL DEFAULT 'untested',
  `lastError` varchar(300),
  INDEX `provider_selection` (`capability`, `enabled`, `isDefault`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_platform_settings` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `key` varchar(30) NOT NULL UNIQUE,
  `registrationEnabled` boolean NOT NULL,
  `supportEmail` varchar(254),
  `maintenanceMessage` text
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_usage_events` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `capability` varchar(20) NOT NULL,
  `provider` varchar(80) NOT NULL,
  `units` decimal(18,4) NOT NULL,
  `success` boolean NOT NULL,
  `errorCode` varchar(100),
  `latencyMs` decimal(18,4),
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_audit_logs` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `shop` varchar(128) NOT NULL,
  `actor` varchar(128) NOT NULL,
  `action` varchar(120) NOT NULL,
  `resource` varchar(80) NOT NULL,
  `resourceId` varchar(128),
  `metadata` json,
  `ipHash` varchar(128),
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`actor`) REFERENCES `dukaan_users` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dukaan_platform_audit_logs` (
  `id` varchar(128) NOT NULL PRIMARY KEY,
  `createdAt` datetime(3) NOT NULL,
  `updatedAt` datetime(3) NOT NULL,
  `actor` varchar(128) NOT NULL,
  `action` varchar(120) NOT NULL,
  `shop` varchar(128),
  `resourceId` varchar(128),
  `metadata` json,
  INDEX `shop_created` (`shop`, `createdAt`, `id`),
  FOREIGN KEY (`actor`) REFERENCES `dukaan_superadmins` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`shop`) REFERENCES `dukaan_shops` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

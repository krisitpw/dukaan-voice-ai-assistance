-- Additive reviewed delivery state. No permanent invoice URLs are stored.
CREATE TABLE IF NOT EXISTS dukaan_invoice_deliveries (
  id varchar(36) PRIMARY KEY,
  shop varchar(128) NOT NULL,
  userId varchar(128) NOT NULL,
  bill varchar(128) NOT NULL,
  customer varchar(128) NOT NULL,
  requestId varchar(36) NOT NULL,
  snapshotHash char(64) NOT NULL,
  status varchar(20) NOT NULL,
  providerMessageId varchar(255) NULL,
  errorCode varchar(40) NULL,
  expiresAt datetime(3) NOT NULL,
  createdAt datetime(3) NOT NULL,
  updatedAt datetime(3) NOT NULL,
  UNIQUE KEY delivery_request (shop,userId,requestId),
  INDEX delivery_shop_bill (shop,bill,createdAt),
  FOREIGN KEY (shop) REFERENCES dukaan_shops(id) ON DELETE RESTRICT,
  FOREIGN KEY (bill) REFERENCES dukaan_bills(id) ON DELETE RESTRICT,
  FOREIGN KEY (customer) REFERENCES dukaan_customers(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- Retain verified statuses that arrive before the outbound API response is persisted.
CREATE TABLE IF NOT EXISTS dukaan_whatsapp_receipts (
  providerMessageId varchar(255) NOT NULL,
  phoneNumberId varchar(32) NOT NULL,
  status varchar(20) NOT NULL,
  errorCode varchar(32) NULL,
  updatedAt datetime(3) NOT NULL,
  PRIMARY KEY (providerMessageId,phoneNumberId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

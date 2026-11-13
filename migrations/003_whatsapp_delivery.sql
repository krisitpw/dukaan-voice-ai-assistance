CREATE TABLE IF NOT EXISTS dukaan_whatsapp_messages (
  id varchar(128) NOT NULL PRIMARY KEY,
  shop varchar(128) NOT NULL,
  providerMessageId varchar(255) NOT NULL UNIQUE,
  phoneNumberId varchar(32) NOT NULL,
  status varchar(20) NOT NULL,
  errorCode varchar(32) NULL,
  createdAt datetime(3) NOT NULL,
  updatedAt datetime(3) NOT NULL,
  INDEX shop_created (shop,createdAt),
  FOREIGN KEY (shop) REFERENCES dukaan_shops(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

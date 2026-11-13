CREATE TABLE IF NOT EXISTS dukaan_invoice_counters (
  shop varchar(128) NOT NULL PRIMARY KEY,
  nextNumber bigint unsigned NOT NULL DEFAULT 0,
  FOREIGN KEY (shop) REFERENCES dukaan_shops(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

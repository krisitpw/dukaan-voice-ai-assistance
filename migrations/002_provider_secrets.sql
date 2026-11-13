-- Provider credentials are separate from business records. No plaintext values.
CREATE TABLE IF NOT EXISTS dukaan_provider_secrets (
  provider varchar(30) NOT NULL,
  name varchar(80) NOT NULL,
  ciphertext text NOT NULL,
  iv varchar(32) NOT NULL,
  authTag varchar(32) NOT NULL,
  updatedBy varchar(128) NOT NULL,
  updatedAt datetime(3) NOT NULL,
  PRIMARY KEY (provider, name),
  FOREIGN KEY (updatedBy) REFERENCES dukaan_superadmins(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

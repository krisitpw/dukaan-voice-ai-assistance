ALTER TABLE `dukaan_platform_integrations`
  ADD COLUMN `voiceId` varchar(80) NULL,
  ADD COLUMN `locale` varchar(20) NULL,
  ADD COLUMN `baseUrl` varchar(180) NULL,
  ADD COLUMN `rate` int NULL,
  ADD COLUMN `pitch` int NULL,
  ADD COLUMN `sampleRate` int NULL;

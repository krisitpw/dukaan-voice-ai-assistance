CREATE TABLE IF NOT EXISTS dukaan_voice_settings (
  id varchar(32) PRIMARY KEY, config json NOT NULL, updatedAt datetime(3) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS dukaan_voice_agents (
  configHash varchar(64) PRIMARY KEY, appId varchar(64) NOT NULL, remoteId varchar(128) NOT NULL, createdAt datetime(3) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS dukaan_voice_sessions (
  id varchar(36) PRIMARY KEY, shop varchar(128) NOT NULL, userId varchar(128) NOT NULL,
  requestId varchar(36) NOT NULL, transport varchar(16) NOT NULL, mode varchar(16) NOT NULL,
  status varchar(20) NOT NULL, config json NOT NULL, channel varchar(64) NOT NULL,
  clientUid varchar(20) NOT NULL, agentUid varchar(20) NOT NULL,
  remoteId varchar(128) NULL, toolHash varchar(64) NULL, context json NULL,
  expiresAt datetime(3) NOT NULL, createdAt datetime(3) NOT NULL, updatedAt datetime(3) NOT NULL,
  UNIQUE KEY voice_start_request (shop,userId,requestId), KEY voice_owner (shop,userId,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS dukaan_voice_actions (
  id varchar(36) PRIMARY KEY, sessionId varchar(36) NOT NULL, revision int NOT NULL,
  resource varchar(32) NOT NULL, recordId varchar(128) NOT NULL, createdAt datetime(3) NOT NULL,
  UNIQUE KEY voice_action_once (sessionId,revision)
) ENGINE=InnoDB;

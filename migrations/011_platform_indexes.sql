-- Additive platform list/aggregate indexes. No data or existing indexes changed.
CREATE INDEX shops_created ON dukaan_shops (createdAt,id);
CREATE INDEX usage_created_provider ON dukaan_usage_events (createdAt,provider,capability);
CREATE INDEX platform_audit_created ON dukaan_platform_audit_logs (createdAt,id);
CREATE INDEX subscriptions_status_end ON dukaan_subscriptions (status,endsAt);
CREATE INDEX voice_sessions_created ON dukaan_voice_sessions (createdAt,mode);

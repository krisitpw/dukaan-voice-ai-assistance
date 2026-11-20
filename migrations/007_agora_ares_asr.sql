UPDATE dukaan_voice_settings
SET config = JSON_SET(config, '$.asrProvider', 'ares'),
    updatedAt = UTC_TIMESTAMP(3)
WHERE id = 'agora'
  AND JSON_UNQUOTE(JSON_EXTRACT(config, '$.asrProvider')) = 'deepgram';

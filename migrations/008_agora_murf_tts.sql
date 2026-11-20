UPDATE dukaan_voice_settings
SET config = JSON_REMOVE(
      JSON_SET(JSON_SET(config, '$.ttsProvider', 'murf'), '$.ttsModel', 'FALCON'),
      '$.asrModel',
      '$.voice'
    ),
    updatedAt = UTC_TIMESTAMP(3)
WHERE id = 'agora';

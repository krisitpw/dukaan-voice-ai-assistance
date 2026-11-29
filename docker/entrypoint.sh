#!/bin/sh
set -eu

if [ ! -s /app/runtime/.env.local ]; then
  echo 'Docker runtime configuration is missing. Start with docker compose up --build.' >&2
  exit 1
fi

# The Compose database is isolated from the host/XAMPP database.
# Reuse the existing checksum-checked migrations and idempotent starter seed.
pnpm db:setup
pnpm db:seed
exec pnpm start

#!/bin/sh
# Prepares the /data volume, applies database migrations (and turns on WAL
# mode), then runs the container's command (npm start by default).
set -e

mkdir -p "$DATA_DIR" "$UPLOADS_DIR"

node --disable-warning=ExperimentalWarning other/migrate.ts prisma/migrations

exec "$@"

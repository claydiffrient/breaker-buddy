#!/bin/sh
# Prepares the /data volume, applies database migrations, then runs the
# container's command (npm start by default).
set -e

mkdir -p "$DATA_DIR" "$UPLOADS_DIR"

node /myapp/other/migrate.ts

# WAL mode reduces lock contention between requests (the setting persists in
# the database file). The app creates the cache database on first start.
node -e "
const { DatabaseSync } = require('node:sqlite')
const { existsSync } = require('node:fs')
for (const file of [process.env.DATABASE_PATH, process.env.CACHE_DATABASE_PATH]) {
  if (!existsSync(file)) continue
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL;')
  db.close()
}
"

exec "$@"

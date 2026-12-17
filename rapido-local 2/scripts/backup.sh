#!/bin/sh
# Copies the database (safely, using SQLite's backup) and uploads into a dated folder.
# Usage: DATA_DIR=/data sh scripts/backup.sh /backups
set -e
DATA_DIR="${DATA_DIR:-./var}"
OUT="${1:-./backups}/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
node --disable-warning=ExperimentalWarning -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[1]);
db.exec(\"VACUUM INTO '\" + process.argv[2] + \"'\");
" "$DATA_DIR/rapido-local.sqlite" "$OUT/rapido-local.sqlite"
cp -R "$DATA_DIR/uploads" "$OUT/uploads"
echo "Backup written to $OUT"

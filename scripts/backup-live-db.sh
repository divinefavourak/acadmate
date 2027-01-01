#!/usr/bin/env bash
# Copies the live database from the server to this computer.
#
#   scripts/backup-live-db.sh                  database only
#   scripts/backup-live-db.sh --with-settings  also the server's .env.production (passwords and keys)
#
# Saves to ~/acadmate-backups, readable only by you, and keeps the newest 14.
# It only reads from the server. The files hold students' personal data: never
# commit, share or upload them anywhere public.
#
# To look inside or restore (into a NEW, empty database, never straight over the live one):
#   pg_restore --list FILE
#   pg_restore --no-owner --dbname=postgresql://... FILE
set -euo pipefail
umask 077

SERVER="${BACKUP_SERVER:-jesutobi@hackclub.app}"
DIR="${BACKUP_DIR:-$HOME/acadmate-backups}"
DB_NAME="${BACKUP_DB:-acadmate}"
DB_USER="${BACKUP_DB_USER:-jesutobi}"
KEEP=14

# Runs a command on the server. "local" runs it here, for testing.
remote() {
  if [ "$SERVER" = local ]; then bash -c "$1"; else ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$1"; fi
}
fail() { echo "Backup failed: $1" >&2; exit 1; }

mkdir -p "$DIR"
name="acadmate-$(date +%Y-%m-%d-%H%M%S)"
part="$DIR/$name.partial"
trap 'rm -f "$part"' EXIT

db="$(remote "docker ps --filter label=com.docker.compose.service=db --format '{{.Names}}' | grep -i acadmate | head -1")" || true # its exit code isn't reliable, see below
[ -n "$db" ] || fail "couldn't reach $SERVER, or its Acadmate database isn't running"

echo "Copying $DB_NAME from $SERVER ($db)…"
# The server's SSH gateway can drop the end of a large file and still report success, or report an error after
# sending all of it. So its exit code isn't trusted: the copy must match the checksum taken on the server.
# The temporary file is in memory (/dev/shm), so this works even when the server's disk is full.
sums="$(mktemp)"
trap 'rm -f "$part" "$sums"' EXIT
remote "t=\$(mktemp -p /dev/shm); trap 'rm -f \$t' EXIT; docker exec $db pg_dump -U $DB_USER -Fc $DB_NAME > \$t || exit 1; echo SUM \$(sha256sum < \$t | cut -d' ' -f1) >&2; cat \$t; sleep 4" > "$part" 2> "$sums" || true
want="$(sed -n 's/^SUM //p' "$sums")"
[ -n "$want" ] || { grep -v '^SUM' "$sums" >&2 || true; fail "the database couldn't be read"; }
[ "$want" = "$(sha256sum < "$part" | cut -d' ' -f1)" ] || fail "the copy stopped partway. Run it again"

# A backup nobody has opened isn't a backup: read its contents with the same Postgres version.
tables="$(docker run --rm -i postgres:17 pg_restore --list < "$part" | grep -c ' TABLE DATA ')" || fail "the file can't be read"
[ "$tables" -ge 10 ] || fail "only $tables tables in it"
users="$(docker run --rm -i postgres:17 pg_restore --data-only --table=users -f - < "$part" | awk '/^COPY /{on=1;next} /^\\\.$/{on=0} on' | wc -l)"

mv "$part" "$DIR/$name.dump"
echo "Saved $DIR/$name.dump ($(du -h "$DIR/$name.dump" | cut -f1), $tables tables, $users users)"

if [ "${1:-}" = --with-settings ]; then
  folder="$(remote "docker inspect -f '{{ index .Config.Labels \"com.docker.compose.project.working_dir\" }}' $db")" || true
  remote "cat '$folder/acadmate-api/.env.production' && echo '# end of file'" > "$DIR/$name.env" || true
  grep -q '^# end of file$' "$DIR/$name.env" || { rm -f "$DIR/$name.env"; fail "the database is saved, but .env.production couldn't be read"; }
  echo "Saved $DIR/$name.env. It holds passwords and keys."
fi

# Names carry the date, so sorting them sorts by age.
printf '%s\n' "$DIR"/acadmate-*.dump | sort -r | tail -n +$((KEEP + 1)) | while read -r old; do rm -f "$old" "${old%.dump}.env"; done

#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"

cat > "$TMP/bin/sudo" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == -u && "$2" == postgres ]] || exit 90
shift 2
exec "$@"
MOCK
cat > "$TMP/bin/psql" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == -d && "$2" == secondbrain && "$3" == -tAc ]]; then
  [[ "${ROLE_QUERY_FAIL:-0}" != 1 ]] || exit 92
  [[ "${ROLE_EXISTS:-0}" == 1 ]] && printf '1\n'
  exit 0
fi
if [[ "$1" == -d && "$2" == secondbrain && "$3" == -qc ]]; then
  printf '%s\n' "$4" >> "$PSQL_CALL_LOG"
  exit 0
fi
exit 91
MOCK
chmod +x "$TMP/bin/sudo" "$TMP/bin/psql"

PATH="$TMP/bin:$PATH" PSQL_CALL_LOG="$TMP/missing.log" bash "$HERE/provision-migration-roles.sh"
grep -Fxq 'CREATE ROLE sb_book_worker NOLOGIN NOBYPASSRLS' "$TMP/missing.log"

PATH="$TMP/bin:$PATH" ROLE_EXISTS=1 PSQL_CALL_LOG="$TMP/existing.log" bash "$HERE/provision-migration-roles.sh"
grep -Fxq 'ALTER ROLE sb_book_worker NOLOGIN NOBYPASSRLS' "$TMP/existing.log"

if PATH="$TMP/bin:$PATH" ROLE_QUERY_FAIL=1 PSQL_CALL_LOG="$TMP/failed.log" bash "$HERE/provision-migration-roles.sh"; then
  echo 'expected role lookup failure to stop provisioning' >&2
  exit 1
fi
[[ ! -e "$TMP/failed.log" ]]

echo 'migration role provisioning: create missing, enforce existing, and stop on lookup failure'

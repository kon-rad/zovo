#!/usr/bin/env bash
# Provision roles that versioned migrations grant policies to. Run as root
# during deploy, before the app user applies migrations.
set -euo pipefail

role_exists="$(sudo -u postgres psql -d secondbrain -tAc "SELECT 1 FROM pg_roles WHERE rolname='sb_book_worker'")"
if [[ "$role_exists" == "1" ]]; then
  sudo -u postgres psql -d secondbrain -qc 'ALTER ROLE sb_book_worker NOLOGIN NOBYPASSRLS'
else
  sudo -u postgres psql -d secondbrain -qc 'CREATE ROLE sb_book_worker NOLOGIN NOBYPASSRLS'
fi

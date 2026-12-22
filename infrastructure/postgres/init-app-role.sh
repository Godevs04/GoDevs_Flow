#!/bin/sh
# Runs once, when the postgres container initialises an empty data directory. Creates the restricted role the
# API connects as: not a superuser and not exempt from row-level security, so tenant isolation applies to it.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE gdf_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${GDF_APP_PASSWORD}';
SQL

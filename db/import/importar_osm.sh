#!/usr/bin/env bash
# Uso: ./importar_osm.sh la_rioja.osm
# Requiere variables PGHOST PGUSER PGPASSWORD PGDATABASE (o los valores por defecto).
set -euo pipefail
OSM="${1:?Falta el archivo .osm}"
DIR="$(cd "$(dirname "$0")" && pwd)"
export PGHOST="${PGHOST:-localhost}" PGUSER="${PGUSER:-kamino}" PGPASSWORD="${PGPASSWORD:-kamino}" PGDATABASE="${PGDATABASE:-kamino}"

psql -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA IF NOT EXISTS osm_staging;'
osm2pgrouting -f "$OSM" -c "$DIR/mapconfig_peatonal.xml" -d "$PGDATABASE" \
  -h "$PGHOST" -U "$PGUSER" -W "$PGPASSWORD" --schema osm_staging --clean
psql -v ON_ERROR_STOP=1 -f "$DIR/cargar_red.sql"

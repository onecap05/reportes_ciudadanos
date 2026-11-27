#!/bin/sh
set -eu
for db in identity_db incident_db geospatial_db community_db notification_db; do
  psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
       --set=ON_ERROR_STOP=1 --command="CREATE DATABASE \"$db\";"
done
psql --username "$POSTGRES_USER" --dbname geospatial_db \
     --set=ON_ERROR_STOP=1 --command='CREATE EXTENSION IF NOT EXISTS postgis;'

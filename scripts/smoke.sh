#!/usr/bin/env sh
set -eu
printf '%s\n' 'UrbanGo - pruebas de salud'
for path in health api/identity/health api/incidents/health api/geo/health api/community/health api/notifications/health; do
  echo "GET http://localhost:8080/$path"
  curl --fail --silent --show-error "http://localhost:8080/$path"
  echo
 done
curl --get --fail --silent --show-error \
  --data-urlencode 'text=Se fue la luz en toda mi colonia' \
  'http://localhost:8080/api/incidents/categories/suggestions'
echo

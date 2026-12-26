#!/bin/sh
# Updates a running installation: sh update.sh 1.2.0
# Run it in the folder with compose.yaml. Goes back to the old version if the new one does not start.
set -eu
new=${1:?Usage: sh update.sh <version>}
[ -f compose.yaml ] && [ -f .env ] || { echo "Run this in the folder with compose.yaml and .env" >&2; exit 1; }
old=$(sed -n 's/^VERSION=//p' .env)
old=${old:-latest}

set_version() {
  if grep -q '^VERSION=' .env; then sed -i "s/^VERSION=.*/VERSION=$1/" .env; else echo "VERSION=$1" >> .env; fi
}
healthy() {
  i=0
  while [ $i -lt 40 ]; do
    [ "$(docker inspect -f '{{.State.Health.Status}}' lanton 2>/dev/null)" = healthy ] && return 0
    i=$((i + 1)); sleep 2
  done
  return 1
}

VERSION=$new docker compose pull
docker compose stop
backup="data-before-$new-$(date +%Y%m%d-%H%M%S).tar.gz"
# Runs in a container, because the files belong to the container's user.
if ! docker run --rm -v "$PWD:/w" -w /w --user 0 --entrypoint tar "ghcr.io/konrad2002/lanton:$new" czf "$backup" --exclude=data/cache --exclude=data/backups data; then
  echo "The backup failed, starting $old again" >&2
  docker compose start
  exit 1
fi
set_version "$new"
if docker compose up -d && healthy; then
  echo "Now running $new. Backup of the old data: $backup"
else
  echo "Version $new does not start, going back to $old" >&2
  docker compose logs --tail 30 >&2
  set_version "$old"
  docker compose stop
  docker run --rm -v "$PWD:/w" -w /w --user 0 --entrypoint sh "ghcr.io/konrad2002/lanton:$old" -c "rm -f data/lanton.db* && tar xzf '$backup'"
  docker compose up -d
  exit 1
fi

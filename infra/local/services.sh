#!/usr/bin/env bash
# Project-local dev services without Docker: Postgres on 54329, Redis on 63799.
# Data lives in ./.data (git-ignored). Trust auth is bound to 127.0.0.1 only: DEV USE ONLY.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DATA="$ROOT/.data"
PGDATA="$DATA/postgres"
PGPORT=54329
REDIS_PORT=63799

pg_bin() { command -v "$1" || echo "/opt/homebrew/opt/postgresql@16/bin/$1"; }

up() {
  mkdir -p "$DATA/redis"
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    "$(pg_bin initdb)" -D "$PGDATA" -U aicos --auth=trust --encoding=UTF8 --no-locale >/dev/null
    echo "listen_addresses = '127.0.0.1'" >> "$PGDATA/postgresql.conf"
    echo "port = $PGPORT" >> "$PGDATA/postgresql.conf"
    echo "unix_socket_directories = '$PGDATA'" >> "$PGDATA/postgresql.conf"
  fi
  if ! "$(pg_bin pg_ctl)" -D "$PGDATA" status >/dev/null 2>&1; then
    "$(pg_bin pg_ctl)" -D "$PGDATA" -l "$DATA/postgres.log" -w start >/dev/null
  fi
  for db in aicos_dev aicos_test aicos_e2e; do
    "$(pg_bin psql)" -h 127.0.0.1 -p $PGPORT -U aicos -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
      || "$(pg_bin createdb)" -h 127.0.0.1 -p $PGPORT -U aicos "$db"
  done
  if ! redis-cli -p $REDIS_PORT ping >/dev/null 2>&1; then
    redis-server --port $REDIS_PORT --bind 127.0.0.1 --dir "$DATA/redis" --daemonize yes \
      --logfile "$DATA/redis.log" --pidfile "$DATA/redis.pid" --maxmemory-policy noeviction >/dev/null
  fi
  status
}

down() {
  "$(pg_bin pg_ctl)" -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  redis-cli -p $REDIS_PORT shutdown nosave >/dev/null 2>&1 || true
  echo "stopped"
}

status() {
  if "$(pg_bin pg_isready)" -h 127.0.0.1 -p $PGPORT >/dev/null 2>&1; then echo "postgres: up (127.0.0.1:$PGPORT)"; else echo "postgres: down"; fi
  if redis-cli -p $REDIS_PORT ping >/dev/null 2>&1; then echo "redis:    up (127.0.0.1:$REDIS_PORT)"; else echo "redis:    down"; fi
}

case "${1:-status}" in up) up ;; down) down ;; status) status ;; *) echo "usage: $0 up|down|status"; exit 1 ;; esac

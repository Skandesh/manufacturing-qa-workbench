#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP_FILE="$ROOT_DIR/.venv/.requirements-installed"

if [ ! -d "$ROOT_DIR/.venv" ]; then
  python3 -m venv "$ROOT_DIR/.venv"
fi

source "$ROOT_DIR/.venv/bin/activate"

if [ ! -f "$STAMP_FILE" ] || [ "$ROOT_DIR/requirements.txt" -nt "$STAMP_FILE" ]; then
  python -m pip install --upgrade pip >/dev/null
  python -m pip install -r "$ROOT_DIR/requirements.txt" >/dev/null
  touch "$STAMP_FILE"
fi

exec "$@"

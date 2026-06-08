#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f ".env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env.local"
  set +a
fi

if [[ -n "${HERMES_WSL_DISTRO:-}" ]]; then
  echo "HERMES_WSL_DISTRO is for Windows + WSL only. Unset it on native Linux." >&2
  exit 1
fi

exec npm run start

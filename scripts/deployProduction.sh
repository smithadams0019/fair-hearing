#!/usr/bin/env bash
# Deploys to production. The committed manifest has no development web trigger; this refuses if one was added.
set -euo pipefail
cd "$(dirname "$0")/.."
forge whoami >/dev/null || { echo "Sign in to the Forge CLI first"; exit 1; }
if grep -q devHarness manifest.yml; then echo "manifest.yml has the development web trigger: git checkout manifest.yml"; exit 1; fi
npm run build:ui
for i in 1 2 3 4; do
  if forge deploy --non-interactive -e production "$@"; then exit 0; fi
  echo "Deploy attempt $i failed; retrying"
  sleep 20
done
exit 1

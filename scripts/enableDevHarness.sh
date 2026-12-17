#!/usr/bin/env bash
# Adds the development-only web trigger (src/resolvers/devHarness.ts) for a DEVELOPMENT deploy only.
# Usage: scripts/enableDevHarness.sh && forge deploy -e development, then `git checkout manifest.yml`.
# The committed manifest never carries it; scripts/deployProduction.sh refuses to deploy while it is present.
set -euo pipefail
cd "$(dirname "$0")/.."
node -e '
const fs = require("fs");
let s = fs.readFileSync("manifest.yml", "utf8");
if (!/devHarness/.test(s)) {
  s = s.replace(/\n  function:\n/, "\n  webtrigger:\n    - key: fh-dev-harness\n      function: devHarness\n  function:\n    - { key: devHarness, handler: resolvers/devHarness.devHarness }\n");
  fs.writeFileSync("manifest.yml", s);
}
console.log("development web trigger added; do not deploy this to production");
'

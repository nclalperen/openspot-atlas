#!/usr/bin/env bash
# Checks the rules in SPEC.md that must never be broken. See the table in PLAN.md.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$here/audit_invariants.py" "$@"

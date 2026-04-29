#!/usr/bin/env bash
# Automated git backup script
# Usage: ./scripts/backup.sh "commit message"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

MESSAGE="${*:-Checkpoint $(date +%Y-%m-%d)}"

# Check if git repo
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "Not a git repository. Run 'git init' first."
  exit 1
fi

# Check for changes
if git diff --quiet && git diff --cached --quiet && [[ -z "$(git ls-files --others --exclude-standard)" ]]; then
  echo "Nothing to commit — working tree clean."
  exit 0
fi

git add -A
git commit -m "$MESSAGE"
git push

echo "Backed up: $MESSAGE"

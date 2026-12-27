#!/usr/bin/env bash
# Push this repo's main branch to GitHub.
#   GITHUB_TOKEN=ghp_xxx ./push.sh      (token needs "repo" / Contents: write access)
#   ./push.sh                           (if git credentials are already configured on this machine)
set -euo pipefail
cd "$(dirname "$0")"
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  git init -b main
  git add -A
  git -c user.name="Trivial Matters" -c user.email="trivialmatters@users.noreply.github.com" commit -m "Trivial Matters: Android TV game + 7,000-question bank"
fi
REMOTE="https://github.com/N4ZXI/trivial-matters.git"
if [ -n "${GITHUB_TOKEN:-}" ]; then
  REMOTE="https://x-access-token:${GITHUB_TOKEN}@github.com/N4ZXI/trivial-matters.git"
fi
# --force replaces the empty auto-generated README commit on GitHub with this full history.
git push --force "$REMOTE" main

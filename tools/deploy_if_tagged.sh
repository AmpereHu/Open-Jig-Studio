#!/usr/bin/env bash
# Deploy command for Cloudflare Workers Builds: production is released by version tag.
#
# Every push to main starts a build. This script deploys only when the commit being
# built carries a v* tag on GitHub; otherwise it ends successfully without deploying.
# The tag must match js/version.js (tools/set_version.py), otherwise the deploy stops.
# Push the tag together with the commit, or the build may run before the tag exists:
#
#   git push --atomic origin main v2026.12.16-1000
#
# To deploy by hand, run `npx wrangler deploy -c frontend/wrangler.jsonc` directly instead.
set -euo pipefail

REPO_URL="https://github.com/AmpereHu/Open-Jig-Studio.git"
sha="${WORKERS_CI_COMMIT_SHA:?set by Cloudflare Workers Builds; run npx wrangler deploy -c frontend/wrangler.jsonc to deploy by hand}"

# Annotated tags list the commit on their peeled "^{}" line, lightweight tags directly.
# A failed lookup stops the script here, so it is never mistaken for "no tag".
tags="$(git ls-remote --tags "$REPO_URL" 'v*')"
tag="$(awk -v sha="$sha" '$1 == sha { sub("refs/tags/", "", $2); sub(/\^\{\}$/, "", $2); print $2; exit }' <<<"$tags")"

if [ -z "$tag" ]; then
  echo "No version tag on ${sha}; skipping deploy."
  exit 0
fi

# The app shows js/version.js as its version: never publish one that names another release.
python3 tools/set_version.py --check "$tag"

echo "Deploying ${tag} (${sha})"
npx wrangler deploy -c frontend/wrangler.jsonc

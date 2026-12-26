#!/usr/bin/env bash
set -euo pipefail

PACKAGE="${PACKAGE:-@brainervirus/opencode-usage}"
REPO="${REPO:-BrainerVirus/opencode-usage}"
WORKFLOW="${WORKFLOW:-release.yml}"

otp_args=()
if [[ -n "${NPM_OTP:-}" ]]; then
  otp_args=(--otp "$NPM_OTP")
fi

say() { printf '%s\n' "$*"; }

trust=(npm trust)
if ! npm trust github --help 2>&1 | grep -q -- '--allow-publish'; then
  say "local npm lacks --allow-publish; using npx npm@11.21.3"
  trust=(npx -y npm@11.21.3 trust)
fi

say "npm user: $(npm whoami)"
say "package:  $PACKAGE"
say "repo:     $REPO"
say "workflow: .github/workflows/$WORKFLOW"

if gh label list --limit 100 --json name --jq '.[].name' | grep -qx 'semantic-release'; then
  say "semantic-release label already exists"
else
  gh label create semantic-release --color B60205 --description "semantic-release failure"
fi

"${trust[@]}" github "$PACKAGE" --file "$WORKFLOW" --repo "$REPO" --allow-publish --yes "${otp_args[@]}"
say "done — verify with: npm trust list $PACKAGE"

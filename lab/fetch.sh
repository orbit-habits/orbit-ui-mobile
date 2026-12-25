set -euo pipefail
# Brings the builds of this run, or of an earlier run with the same files.
fetch() {
  id=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=20" --jq '[.artifacts[]|select(.expired|not)][0].id')
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$RUNNER_TEMP/$2.zip"
  mkdir -p "$RUNNER_TEMP/$2"
  unzip -qo "$RUNNER_TEMP/$2.zip" -d "$RUNNER_TEMP/$2-zip"
  tar -C "$RUNNER_TEMP/$2" -xzf "$RUNNER_TEMP/$2-zip/"*.tgz
}
fetch lab-api api
for v in $(jq -r '.versions[]' lab/plan.json); do fetch "lab-web-$(jq -r ".$v.key" lab/plan.json)" "web-$v"; done

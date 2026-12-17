# GitHub can save a write and still answer with an error, so a failed write is read back before it is sent
# again or counted as failed. https://github.com/softprops/action-gh-release/blob/master/src/github.ts

# github_record READ_PATH MATCH WRITE_PATH BODY
# MATCH is a jq filter over the READ_PATH answer that prints the record, and exits nonzero when it is absent.
# Prints the written record, or the record that the read found.
github_record() (
  set -uo pipefail
  local read_path="$1" match="$2" write_path="$3" body="$4" attempt response records
  for attempt in 1 2 3; do
    if response=$(gh api --method POST "$write_path" --input - <<< "$body"); then
      printf '%s\n' "$response"; return 0
    fi
    sleep "$((attempt * 2))"
    records=$(gh api "$read_path") || return 1
    if response=$(jq -ec "$match" <<< "$records"); then printf '%s\n' "$response"; return 0; fi
  done
  echo "GitHub saved no record after 3 writes to ${write_path}" >&2
  return 1
)

# Records the web image of this run as a successful deployment of RELEASE_ENVIRONMENT.
record_web_deployment() (
  set -euo pipefail
  local deployments="repos/${GITHUB_REPOSITORY}/deployments" body id
  body=$(jq -nc --arg ref "$SOURCE_REF" --arg sha "$SOURCE_SHA" --arg digest "$DIGEST" --arg url "$DEPLOYMENT_URL" \
    --arg environment "$RELEASE_ENVIRONMENT" --arg run "$GITHUB_RUN_ID" \
    '{ref:$sha,environment:$environment,auto_merge:false,required_contexts:[],production_environment:($environment == "production"),description:("Web image " + $digest),payload:{source_ref:$ref,sha:$sha,digest:$digest,url:$url,run_id:$run}}')
  # The run id keeps the record of an earlier release of the same digest out of the read.
  id=$(github_record "${deployments}?sha=${SOURCE_SHA}&environment=${RELEASE_ENVIRONMENT}&per_page=100" \
    '[.[] | select(.payload.digest == env.DIGEST and .payload.run_id == env.GITHUB_RUN_ID)] | first // false' \
    "$deployments" "$body" | jq -er '.id')
  body=$(jq -nc --arg url "$DEPLOYMENT_URL" --arg environment "$RELEASE_ENVIRONMENT" \
    '{state:"success",environment:$environment,environment_url:$url}')
  github_record "${deployments}/${id}/statuses?per_page=100" 'any(.[]; .state == "success")' \
    "${deployments}/${id}/statuses" "$body" > /dev/null
)

# record_commit_status STATE CONTEXT
# Sets one commit status of SOURCE_SHA with the URL of this run.
record_commit_status() (
  set -euo pipefail
  export STATE="$1" CONTEXT="$2" TARGET_URL="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
  github_record "repos/${GITHUB_REPOSITORY}/commits/${SOURCE_SHA}/statuses?per_page=100" \
    '[.[] | select(.context == env.CONTEXT and .state == env.STATE and .target_url == env.TARGET_URL)] | first // false' \
    "repos/${GITHUB_REPOSITORY}/statuses/${SOURCE_SHA}" \
    "$(jq -nc '{state:env.STATE,context:env.CONTEXT,target_url:env.TARGET_URL}')" > /dev/null
)

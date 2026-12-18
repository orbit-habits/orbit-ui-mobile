# GitHub can apply a write and lose its response, so each record first reads for its effect.
# https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
record_with_read_back() {
  local attempt
  for attempt in 1 2 3; do
    if "$@" write; then return 0; fi
    sleep "$((attempt * 2))"
  done
  # The last write can be the one whose response was lost.
  "$@" read
}

read_list() {
  local list
  list=$(gh api "$1") || return 1
  jq -ce 'if type == "array" then . else false end' <<< "$list"
}

# The newest status of the context counts, so an older answer of this run never hides a later one.
commit_status_once() {
  local context="$1" state="$2" mode="$3" statuses
  local url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
  statuses=$(read_list "repos/${GITHUB_REPOSITORY}/commits/${SOURCE_SHA}/statuses?per_page=100") || return 1
  jq -e --arg context "$context" --arg state "$state" --arg url "$url" \
    'map(select(.context == $context)) | first | .state == $state and .target_url == $url' <<< "$statuses" > /dev/null && return 0
  [ "$mode" = write ] || return 1
  gh api --method POST "repos/${GITHUB_REPOSITORY}/statuses/${SOURCE_SHA}" \
    -f state="$state" -f context="$context" -f target_url="$url" > /dev/null
}

# The run id and attempt name this release, so the record of an earlier release of the same commit never counts.
web_deployment_once() {
  local mode="$1" deployments="repos/${GITHUB_REPOSITORY}/deployments" list id statuses
  list=$(read_list "${deployments}?sha=${SOURCE_SHA}&environment=${RELEASE_ENVIRONMENT}&per_page=100") || return 1
  id=$(jq -r --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
    'map(select(.payload.run_id? == $run and .payload.run_attempt? == $attempt)) | first | .id // ""' <<< "$list") || return 1
  if [ -z "$id" ]; then
    [ "$mode" = write ] || return 1
    id=$(jq -nc --arg ref "$SOURCE_REF" --arg sha "$SOURCE_SHA" --arg digest "$DIGEST" --arg url "$DEPLOYMENT_URL" \
      --arg environment "$RELEASE_ENVIRONMENT" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
      '{ref:$sha,environment:$environment,auto_merge:false,required_contexts:[],production_environment:($environment == "production"),description:("Web image " + $digest),payload:{source_ref:$ref,sha:$sha,digest:$digest,url:$url,run_id:$run,run_attempt:$attempt}}' |
      gh api --method POST "$deployments" --input - | jq -er '.id') || return 1
  fi
  statuses=$(read_list "${deployments}/${id}/statuses?per_page=100") || return 1
  jq -e 'any(.[]; .state == "success")' <<< "$statuses" > /dev/null && return 0
  [ "$mode" = write ] || return 1
  jq -nc --arg url "$DEPLOYMENT_URL" --arg environment "$RELEASE_ENVIRONMENT" \
    '{state:"success",environment:$environment,environment_url:$url}' |
    gh api --method POST "${deployments}/${id}/statuses" --input - > /dev/null
}

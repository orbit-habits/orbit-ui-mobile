# GitHub can answer a write with an error after it stored the write, so a read settles each failed write.

# github_record <write path> <JSON payload> <read path> <jq filter that yields the id of the stored write>
# Prints the id of the record, and sends the write at most 3 times.
github_record() {
  local attempt answer
  for attempt in 1 2 3; do
    if answer=$(gh api --method POST "$1" --input - <<< "$2") && jq -er '.id // empty' <<< "$answer"; then return 0; fi
    if answer=$(gh api "$3") && jq -er "$4" <<< "$answer"; then return 0; fi
    if [ "$attempt" != 3 ]; then sleep "$((attempt * 2))"; fi
  done
  echo "GitHub did not store the write to $1" >&2
  return 1
}

record_web_deployment() {
  local deployments="repos/${GITHUB_REPOSITORY}/deployments" run="${GITHUB_RUN_ID}.${GITHUB_RUN_ATTEMPT}" payload status id
  payload=$(jq -nc --arg ref "$SOURCE_REF" --arg sha "$SOURCE_SHA" --arg digest "$DIGEST" --arg url "$DEPLOYMENT_URL" \
    --arg environment "$RELEASE_ENVIRONMENT" --arg run "$run" \
    '{ref:$sha,environment:$environment,auto_merge:false,required_contexts:[],production_environment:($environment == "production"),description:("Web image " + $digest),payload:{source_ref:$ref,sha:$sha,digest:$digest,url:$url,run:$run}}')
  id=$(github_record "$deployments" "$payload" \
    "${deployments}?sha=${SOURCE_SHA}&environment=${RELEASE_ENVIRONMENT}&per_page=100" \
    "first(.[] | select(.payload.run? == \"${run}\")) | .id") || return 1
  status=$(jq -nc --arg url "$DEPLOYMENT_URL" --arg environment "$RELEASE_ENVIRONMENT" \
    '{state:"success",environment:$environment,environment_url:$url}')
  github_record "${deployments}/${id}/statuses" "$status" "${deployments}/${id}/statuses?per_page=100" \
    'first(.[] | select(.state == "success")) | .id' > /dev/null
}

# record_staging_smoke <pending|success>
# The release admission reads the newest web-staging-smoke status, so only a newest status of this run settles the write.
record_staging_smoke() {
  local url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}" status
  status=$(jq -nc --arg state "$1" --arg url "$url" '{state:$state,context:"web-staging-smoke",target_url:$url}')
  github_record "repos/${GITHUB_REPOSITORY}/statuses/${SOURCE_SHA}" "$status" \
    "repos/${GITHUB_REPOSITORY}/commits/${SOURCE_SHA}/statuses?per_page=100" \
    "first(.[] | select(.context == \"web-staging-smoke\")) | select(.state == \"$1\" and .target_url == \"${url}\") | .id" > /dev/null
}

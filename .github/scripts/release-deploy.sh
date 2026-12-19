# The web deploy and its GitHub record. The production and staging jobs of release.yml source this file.
source "$GITHUB_WORKSPACE/.github/scripts/render-api.sh"
source "$GITHUB_WORKSPACE/.github/scripts/github-record.sh"

# Reads SERVICE_ID, SERVICE_VARIABLE, RELEASE_ENVIRONMENT, IMAGE, DIGEST and RENDER_API_KEY.
deploy_web_image() {
  local image_url="${IMAGE}@${DIGEST}" deploy_id attempt status
  if [ -z "$SERVICE_ID" ]; then
    echo "::error::Missing ${SERVICE_VARIABLE} for ${image_url}" >&2
    return 1
  fi
  if [ -z "$RENDER_API_KEY" ]; then echo "::error::Missing ${RELEASE_ENVIRONMENT} RENDER_API_KEY" >&2; return 1; fi
  if [ "$RELEASE_ENVIRONMENT" = production ] &&
    ! render_get "https://api.render.com/v1/services/${SERVICE_ID}" | jq -e '.serviceDetails.maxShutdownDelaySeconds == 300' > /dev/null; then
    echo "::error::Production web requires serviceDetails.maxShutdownDelaySeconds = 300. Apply render_web_service.production_web in orbit-api infra/production.tf before releasing." >&2
    return 1
  fi
  deploy_id=$(render_deploy "$image_url")
  echo "Requested ${RELEASE_ENVIRONMENT} web deploy ${deploy_id}"
  for attempt in $(seq 1 60); do
    sleep 10
    status=$(render_get "https://api.render.com/v1/services/${SERVICE_ID}/deploys/${deploy_id}" | jq -er '.status')
    echo "Deploy poll ${attempt}: ${status}"
    case "$status" in
      live) echo "The ${RELEASE_ENVIRONMENT} web deploy ${deploy_id} is live"; return 0 ;;
      build_failed|update_failed|pre_deploy_failed|deactivated|canceled) echo "Deploy failed: ${status}" >&2; return 1 ;;
      created|queued|build_in_progress|pre_deploy_in_progress|update_in_progress) ;;
      *) echo "Unknown deploy status: ${status}" >&2; return 1 ;;
    esac
  done
  echo "Timed out waiting for ${RELEASE_ENVIRONMENT} web deploy ${deploy_id}" >&2
  return 1
}

# Reads SOURCE_SHA, SOURCE_REF, DIGEST, DEPLOYMENT_URL and RELEASE_ENVIRONMENT.
record_web_deployment() {
  record_with_read_back web_deployment_once
}

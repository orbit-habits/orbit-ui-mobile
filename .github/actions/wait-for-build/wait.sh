#!/usr/bin/env bash
# Waits for the artifact ARTIFACT of the job JOB of this run, and unpacks it into DIRECTORY. The log of a failed step prints an inline script
# in full, and that hides the real error from a reader of the end of the log. So the script is a file.
set -euo pipefail

# The limit is 15 minutes of a build that runs. The time that the build waits for a machine does not count.
polls=0
while [ "$polls" -lt 90 ]; do
  read -r state job upload < <(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=100" --jq '.jobs[] | select(.name == env.JOB) | "\(.status) \(.conclusion // "running") \([.steps[]? | select(.name == "Upload " + env.ARTIFACT) | .conclusion][0] // "waiting")"') || true
  if [ "$upload" = success ]; then
    for try in 1 2 3; do
      if gh run download "$GITHUB_RUN_ID" -R "$GITHUB_REPOSITORY" -n "$ARTIFACT" -D "$RUNNER_TEMP/$ARTIFACT-$try"; then
        exec tar -C "$DIRECTORY" --zstd -xf "$RUNNER_TEMP/$ARTIFACT-$try/$ARTIFACT.tar.zst"
      fi
      sleep 5
    done
    echo "::error::The artifact $ARTIFACT is gone. Run all the jobs again, not only the failed ones."
    exit 1
  fi
  case "$job" in failure | cancelled | timed_out | skipped)
    echo "::error::The job $JOB ended with $job, so there is no build to test"
    exit 1 ;;
  esac
  case "$state" in queued | waiting | pending | requested) ;; *) polls=$((polls + 1)) ;; esac
  sleep 10
done
echo "::error::The job $JOB gave no artifact $ARTIFACT in time"
exit 1

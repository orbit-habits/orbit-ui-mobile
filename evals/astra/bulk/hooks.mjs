import { healthyApi } from '../credentials.mjs'
import { holdApiRelease, releaseApiHold } from '../eval-hold.mjs'

// The hold keeps a release of the API from mixing two builds in one run.
export async function beforeAll() {
  const health = await healthyApi({ fresh: true })
  holdApiRelease({ name: 'bulk-80', commit: health.commit })
}

export function afterAll() {
  releaseApiHold()
}

import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { driveStateDir, startEvalHold } from '../../tools/lib/eval-hold.mjs'
import { disposableEvalOrigins } from './fixtures/reset.mjs'
import { apiOrigin } from './credentials.mjs'

// One hold for the run of this process: a release of the API in the middle of a run mixes two builds.
let current = null

export function holdApiRelease({ name, commit }) {
  releaseApiHold()
  if (apiOrigin() !== disposableEvalOrigins[0]) return
  current = startEvalHold({ stateDir: process.env.ORBIT_EVAL_HOLD_DIR || driveStateDir(fileURLToPath(new URL('.', import.meta.url))), run: `${name}-${randomUUID().slice(0, 8)}`, commit })
}

export function releaseApiHold() {
  current?.stop()
  current = null
}

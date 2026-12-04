import { load } from "js-yaml"
import { readFileSync, readdirSync } from "node:fs"
import { T, toolPath } from "./_harness.mjs"

const WORKFLOW = "../.github/workflows/mobile-build.yml"
const PATCH_GLOB = "patches/**"

/** The places of the workflow that decide whether the Android compile runs, each with the reason it needs the patch files. */
const missingPatchGlob = (text) => {
  const workflow = load(text)
  const triggers = workflow.on
  const missing = []
  for (const event of ["pull_request", "push"]) {
    if (!triggers[event].paths.includes(PATCH_GLOB)) missing.push(`on.${event}.paths`)
  }
  const key = workflow.jobs.plan.steps.find((step) => step.id === "key")
  const hashed = key.run.match(/hashFiles\(([^)]*)\)/)?.[1] ?? ""
  if (!hashed.includes(`'${PATCH_GLOB}'`)) missing.push("the hashFiles call of the compile pass key")
  return missing
}

export const cases = () => {
  const text = readFileSync(toolPath(WORKFLOW), "utf8")
  const missing = missingPatchGlob(text)
  T("both paths lists and the compile pass key hash include the root patch files", missing.length === 0, `missing in: ${missing.join(", ")}`)

  const stripped = text.replaceAll(/^ *- "patches\/\*\*"\n/gm, "").replace("'patches/**', ", "")
  T("the guard is red when the workflow leaves out the patch files", missingPatchGlob(stripped).length === 3, JSON.stringify(missingPatchGlob(stripped)))

  // The parser keeps the `on` key a string, so a read through the boolean key is dead code.
  const fallback = /[A-Za-z_)]\[true\]/
  const readers = [".github/scripts", "tools/__tests__"].flatMap((directory) =>
    readdirSync(toolPath(`../${directory}`)).filter((file) => /\.m?js$/.test(file)).map((file) => `${directory}/${file}`))
  const offenders = readers.filter((file) => fallback.test(readFileSync(toolPath(`../${file}`), "utf8")))
  T("no test reads a workflow trigger through a boolean key", offenders.length === 0, `boolean key fallback in: ${offenders.join(", ")}`)
}

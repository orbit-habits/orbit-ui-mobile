import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"

const mutant = process.env.ORBIT_MUTANT_SOURCE

if (mutant !== undefined) {
  const driver = new URL("../drive.mjs", import.meta.url).href
  registerHooks({
    load: (url, context, nextLoad) => (url === driver ? { format: "module", source: readFileSync(mutant, "utf8"), shortCircuit: true } : nextLoad(url, context)),
  })

  // The first failed assertion decides a mutant run, so the case module ends there and its exit handlers remove its fixtures.
  const log = console.log
  console.log = (...args) => {
    log(...args)
    if (process.argv[2] === "--module" && String(args[0]).startsWith("FAIL ")) process.exit(1)
  }
}

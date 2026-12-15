import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"

const mutant = process.env.ORBIT_MUTANT_SOURCE

/** Loads the staged mutant source in place of tools/drive.mjs when ORBIT_MUTANT_SOURCE is set. */
if (mutant !== undefined) {
  const driver = new URL("../drive.mjs", import.meta.url).href
  registerHooks({
    load: (url, context, nextLoad) => (url === driver ? { format: "module", source: readFileSync(mutant, "utf8"), shortCircuit: true } : nextLoad(url, context)),
  })
}

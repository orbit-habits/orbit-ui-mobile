/**
 * Classifies a Vitest failure as red from the fields measured on Vitest 4.1.12 (`tools/__tests__/fixtures/red-kinds/errors.json`).
 * Red is a failed `expect` assertion inside a test that loaded. Thrown errors, missing exports, import errors and setup errors are not red.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { stripVTControlCharacters } from "node:util"

export const RED_BAR_FAILURE = "g3-red-missing"
/** The runner ends its git and Vitest calls by its deadline, and each cleanup call by its own limit, so the driver's kill never cuts the cleanup. */
export const RED_DEADLINE_MS = 8 * 60 * 1000
export const RED_CLEANUP_MS = 30 * 1000
export const RED_TIMEOUT_MS = RED_DEADLINE_MS + 2 * RED_CLEANUP_MS + 60 * 1000

const APP_PATH = /^(?:apps\/|packages\/shared\/src\/)/
const PLAYWRIGHT_PATH = /^apps\/[^/]+\/e2e\/.*\.(?:spec|setup|teardown)\.[cm]?[jt]sx?$/
const TEST_SUPPORT_PATH = /\.test\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|__fixtures__|__mocks__|__snapshots__|test-mocks)\//

/** True for a Vitest file, or a file that only Vitest files read, under the app source roots. */
export const isTestPath = (path) => APP_PATH.test(path) && TEST_SUPPORT_PATH.test(path)

/** True when the check applies: a Bug ticket, a changed `.ts` or `.tsx` app source file, no changed Playwright spec and an unchanged `package-lock.json`. */
export const redApplies = ({ labels = [], files }) => labels.includes("Bug") && Array.isArray(files) &&
  files.some((file) => APP_PATH.test(file) && /\.tsx?$/.test(file) && !isTestPath(file) && !PLAYWRIGHT_PATH.test(file)) &&
  !files.some((file) => PLAYWRIGHT_PATH.test(file) || file === "package-lock.json")

const ORDERED_KEYS = ["name", "message", "expected", "actual", "diff", "showDiff", "stack"]
const MATCHER_RECEIVER_HINT = /^expect\(received\)(?:\.not)?\.\w+\(/

/** Copies one `task.result.errors[]` entry with its measured keys first, `stack` cut to its first line, and `rootDir` stripped. */
export const serializeTaskError = (error, rootDir = "") => {
  if (!error || typeof error !== "object") return { message: String(error) }
  const normalizedRoot = rootDir ? `${rootDir.replaceAll("\\", "/").replace(/\/+$/, "")}/` : ""
  const rawRoot = rootDir ? `${rootDir.replace(/[\\/]+$/, "")}/` : ""
  const clean = (value, key = "") => {
    if (typeof value === "string") {
      let text = stripVTControlCharacters(value)
      if (normalizedRoot) text = text.replaceAll(`file:///${normalizedRoot}`, "").replaceAll(`file://${normalizedRoot}`, "").replaceAll(normalizedRoot, "")
      if (rawRoot && rawRoot !== normalizedRoot) text = text.replaceAll(rawRoot, "")
      return key === "stack" ? text.split("\n")[0] : text
    }
    if (Array.isArray(value)) return value.map((item) => clean(item))
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).map((k) => [k, clean(value[k], k)]))
    return value
  }
  const keys = [...ORDERED_KEYS.filter((key) => Object.hasOwn(error, key)), ...Object.keys(error).filter((key) => !ORDERED_KEYS.includes(key))]
  return Object.fromEntries(keys.map((key) => [key, clean(error[key], key)]))
}

/** True when a Vitest `task.result.errors[]` entry is a failed `expect` assertion, read only from fields present in `errors.json`. */
export const isRedError = (error) => {
  if (!error || typeof error !== "object") return false
  if (error.name === "AssertionError") return true
  if (error.__vitest_error_context__ !== undefined && error.__vitest_error_context__ !== null) return true
  if (error.name !== "Error") return false
  if (error.actual !== undefined && error.expected !== undefined) return true
  return MATCHER_RECEIVER_HINT.test(stripVTControlCharacters(String(error.message ?? "")))
}

const errorsOf = (test) => (Array.isArray(test?.errors) ? test.errors : Array.isArray(test?.meta?.errors) ? test.meta.errors : [])

/** Attaches `task.result.errors[]` to each test's `meta.errors`, and writes `errors.json` when `--outputFile.errors=<path>` is set. */
export default class RedReporter {
  onInit(ctx) { this.ctx = ctx }
  onTestCaseResult(testCase) {
    testCase.meta().errors = (testCase.result().errors ?? []).map((error) => serializeTaskError(error, this.ctx?.config?.root))
  }
  onTestRunEnd(testModules) {
    const output = typeof this.ctx?.config?.outputFile === "object" ? this.ctx.config.outputFile?.errors : undefined
    if (!output) return
    const root = this.ctx.config.root
    const entries = [...testModules].sort((a, b) => a.relativeModuleId.localeCompare(b.relativeModuleId)).flatMap((mod) => [
      ...(mod.task.result?.errors ?? []).map((error) => ({ file: mod.relativeModuleId, test: null, error: serializeTaskError(error, root) })),
      ...[...mod.children.allTests()].flatMap((test) =>
        (test.task.result?.errors ?? []).map((error) => ({ file: mod.relativeModuleId, test: test.fullName, error: serializeTaskError(error, root) })),
      ),
    ])
    const target = resolve(root, output)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, `[\n${entries.map((entry) => `  ${JSON.stringify(entry)}`).join(",\n")}\n]\n`)
  }
}

/** Classifies a Vitest JSON report (`testResults`) as `{ verdict: "red", tests }` or `{ verdict: "notred", fact }`. */
export const redOutcome = (report) => {
  const files = Array.isArray(report?.testResults) ? report.testResults : []
  const tests = files.flatMap((file) => file.assertionResults ?? [])
  const red = tests.filter((test) => test.status === "failed" && errorsOf(test).some(isRedError))
  if (red.length > 0) return { verdict: "red", tests: red.map((test) => test.fullName) }
  const unloaded = files.filter((file) => (file.assertionResults ?? []).length === 0 && file.status === "failed").length
  const loadNote = unloaded > 0 ? `${unloaded} test file${unloaded === 1 ? "" : "s"} failed to load (an import or setup error is not red)` : ""
  const fact = tests.length === 0
    ? `No test ran on the old source${loadNote ? `: ${loadNote}` : ""}.`
    : `${tests.length} test${tests.length === 1 ? "" : "s"} ran on the old source and none failed by an \`expect\` assertion${tests.some((test) => test.status === "failed") ? " (the failures were thrown errors, not assertions)" : ""}${loadNote ? `; ${loadNote}` : ""}.`
  return { verdict: "notred", fact: `${fact} A Bug fix needs a Vitest test that fails by assertion on the old source: import only code that the old source already exports, and assert the fixed behavior.` }
}

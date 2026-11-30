/**
 * The red-test check of a Bug fix: the Vitest files that the pull request adds or changes must fail by assertion on the old source.
 * Pure: `redApplies` reads labels and changed paths, `redOutcome` reads the JSON report of Vitest.
 */

export const BUG_LABEL = "Bug"
export const RED_BAR_FAILURE = "g3-red-missing"

const APP_PATH = /^(?:apps\/|packages\/shared\/src\/)/
const PLAYWRIGHT_PATH = /(?:^|\/)e2e\/|\.spec\.[cm]?[jt]sx?$/
const TEST_PATH = /\.test\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|__fixtures__|__mocks__|test-mocks)\//

/** True for a Vitest file or a fixture that a Vitest file reads. */
export const isTestPath = (path) => APP_PATH.test(path) && !PLAYWRIGHT_PATH.test(path) && TEST_PATH.test(path)

/**
 * True when the check applies: the ticket is a Bug, the pull request changes a `.ts` or `.tsx` source file under `apps/` or
 * `packages/shared/src/`, it changes no Playwright spec, and it does not change `package-lock.json`.
 */
export const redApplies = ({ labels = [], files }) => labels.includes(BUG_LABEL) && Array.isArray(files) &&
  files.some((file) => APP_PATH.test(file) && /\.tsx?$/.test(file) && !isTestPath(file)) &&
  !files.some((file) => PLAYWRIGHT_PATH.test(file) && APP_PATH.test(file)) && !files.includes("package-lock.json")

/** The failure messages of Vitest for an `expect` assertion: `AssertionError`, or a frame of the `expect` internals (a matcher added with `expect.extend`, `rejects`, `resolves`). */
const byAssertion = (messages) => messages.some((text) => /^AssertionError\b/.test(text) || text.includes("__VITEST_"))

/**
 * The outcome of one Vitest JSON report: `red` when an `expect` assertion failed inside a test that loaded, otherwise `notred` with the fact
 * for the worker. An import or setup error leaves a file with no test result, so it is never red.
 */
export const redOutcome = (report) => {
  const files = Array.isArray(report?.testResults) ? report.testResults : []
  const tests = files.flatMap((file) => file.assertionResults ?? [])
  const red = tests.filter((test) => test.status === "failed" && byAssertion(test.failureMessages ?? []))
  if (red.length > 0) return { verdict: "red", tests: red.map((test) => test.fullName) }
  const unloaded = files.filter((file) => (file.assertionResults ?? []).length === 0 && file.status === "failed").length
  const fact = tests.length === 0
    ? `No test ran on the old source${unloaded > 0 ? `: ${unloaded} test file${unloaded === 1 ? "" : "s"} failed to load (an import or setup error is not red)` : ""}.`
    : `${tests.length} test${tests.length === 1 ? "" : "s"} ran on the old source and none failed by an \`expect\` assertion${tests.some((test) => test.status === "failed") ? " (the failures were thrown errors, not assertions)" : ""}.`
  return { verdict: "notred", fact: `${fact} A Bug fix needs a Vitest test that fails by assertion on the old source: import only code that the old source already exports, and assert the fixed behavior.` }
}

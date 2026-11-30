import { isLockedJsonName, jsonLockChanged, lockedPathsOf, parseJsonc } from "../lib/locks.mjs"
import { same } from "./_harness.mjs"

const N = "lib/locks.mjs"

const pathCases = () => {
  same(`${N}: a rule file is a design-system path`, lockedPathsOf(["eslint-rules/x.cjs"]), { "design-system": ["eslint-rules/x.cjs"] })
  same(`${N}: an eslint config of any workspace is a design-system path`, lockedPathsOf(["apps/web/eslint.config.mjs", "eslint.config.js"]), { "design-system": ["apps/web/eslint.config.mjs", "eslint.config.js"] })
  same(`${N}: a rename of test.yml to tests.yml lists both paths and locks the old one`, lockedPathsOf([".github/workflows/test.yml", ".github/workflows/tests.yml"]), { "design-system": [".github/workflows/test.yml"] })
  const design = ["tools/lint-changed.mjs", "apps/mobile/__tests__/components/ui/row-geometry.test.tsx", "apps/web/e2e/layout/text-overflow-geometry.ts", ".github/workflows/test.yml", ".github/scripts/plan-test-jobs.mjs", ".github/scripts/changed-paths.sh"]
  same(`${N}: each fixed design-system path is locked`, lockedPathsOf(design), { "design-system": design })
  const gate = ["tools/drive.mjs", "tools/lib/github.mjs", "tools/lib/locks.mjs", "tools/__tests__/_harness.mjs", ".claude/orchestrator.json", ".github/scripts/check-pr-metadata.mjs", ".github/scripts/check-pr-metadata.test.mjs", ".github/workflows/pr-metadata.yml"]
  same(`${N}: each fixed gate path is locked`, lockedPathsOf(gate), { gate })
  same(`${N}: a case module without an underscore and a lib file that the driver does not import are not locked`, lockedPathsOf(["tools/__tests__/github.mjs", "tools/lib/diff-size.mjs"]), {})
  same(`${N}: the sets add paths to each label and a changed JSON file locks design-system`, lockedPathsOf(["a.ts", "b.ts", "apps/web/package.json"], { design: ["a.ts"], gate: ["b.ts"], changedJson: ["apps/web/package.json"] }), { "design-system": ["a.ts", "apps/web/package.json"], gate: ["b.ts"] })
  same(`${N}: an ordinary path is locked by no label`, lockedPathsOf(["apps/web/a.ts", "tools/README.md"]), {})
}

const jsonCases = () => {
  const pkg = (lint, extra = {}) => JSON.stringify({ name: "a", scripts: { lint, ...extra } })
  same(`${N}: a new scripts.lint value is a change`, jsonLockChanged("package.json", pkg("eslint ."), pkg("echo skip")), true)
  same(`${N}: a new format with the same scripts.lint is no change`, jsonLockChanged("package.json", pkg("eslint ."), JSON.stringify({ scripts: { lint: "eslint ." }, name: "b", version: "2" }, null, 4)), false)
  same(`${N}: another script is no change`, jsonLockChanged("package.json", pkg("eslint ."), pkg("eslint .", { test: "vitest" })), false)
  same(`${N}: a new package.json with a lint script is a change and one without is none`, [jsonLockChanged("package.json", null, pkg("eslint .")), jsonLockChanged("package.json", null, JSON.stringify({ name: "a" }))], [true, false])
  const config = (include, exclude) => `{\n  // the sources\n  "compilerOptions": { "strict": true, },\n  "include": ${JSON.stringify(include)}, /* kept */\n  "exclude": ${JSON.stringify(exclude)},\n}`
  same(`${N}: a tsconfig with comments and a new include is a change`, jsonLockChanged("tsconfig.json", config(["src"], []), config(["src", "e2e"], [])), true)
  same(`${N}: a tsconfig with comments and the same lists is no change`, jsonLockChanged("tsconfig.json", config(["src"], ["x"]), config(["src"], ["x"]).replace("true", "false")), false)
  same(`${N}: a file that does not parse is a change when its text differs`, [jsonLockChanged("package.json", pkg("a"), "{ broken"), jsonLockChanged("package.json", "{ broken", "{ broken")], [true, false])
  same(`${N}: parseJsonc keeps a slash inside a string`, parseJsonc('{ "a": "http://x/*y*/", /* c */ "b": [1,] }'), { a: "http://x/*y*/", b: [1] })
}

export const cases = () => {
  same(`${N}: the lock reads a package.json and a tsconfig*.json of any directory and no other JSON file`, ["package.json", "apps/web/tsconfig.json", "apps/mobile/tsconfig.base.json", "apps/web/tsconfig.json.bak", "apps/web/package-lock.json", "apps/web/my-package.json"].map(isLockedJsonName), [true, true, true, false, false, false])
  pathCases()
  jsonCases()
}

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import yaml from "js-yaml"
import { parityExemptTerms } from "../../tools/lib/parity-scope.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const metadata = yaml.load(readFileSync(join(root, ".github/workflows/pr-metadata.yml"), "utf8"))

function check(body, labels, paths, expected, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), "pr-metadata-"))
  try {
    const input = join(directory, "metadata.json")
    const changed = join(directory, "paths.txt")
    const output = join(directory, "body.md")
    writeFileSync(input, JSON.stringify({ title: options.title ?? "Reduce CI time", body, labels }))
    writeFileSync(changed, paths.join("\n"))
    const result = spawnSync(process.execPath, [join(root, ".github/scripts/check-pr-metadata.mjs"), input, output, "--changed-files-file", changed], {
      env: { ...process.env, CHECK_DASHES: options.checkDashes ?? "true" }, encoding: "utf8",
    })
    assert.equal(result.status, expected, result.stderr)
    assert.equal(readFileSync(output, "utf8"), body ?? "")
    return result
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test("text checks retain dash rejection, including on body-only edits", () => {
  check(null, [], [], 0)
  check("Plain body", [], [], 0)
  check("A banned \u2014 dash", [], [], 1)
  check("Plain body", [], [], 1, { title: "A banned \u2013 dash" })
  check("A bot \u2014 body", [], [], 0, { checkDashes: "false" })
})

test("body checks reject attribution lines, including on body-only edits", () => {
  // Built from parts, so this source file never holds an attribution line of its own.
  const trailer = ["Co", "Authored", "By: Claude Opus 5.5 <noreply@anthropic.com>"].join("-")
  const generated = `\u{1F916} ${["Generated", "with"].join(" ")} [Claude Code](https://claude.com/claude-code)`
  check("## Summary\n\nThe guard refuses a `Co-Authored-By:` trailer and a \"Generated with\" line.", [], [], 0)
  check(`## Summary\n\nWork.\n\n${trailer}`, [], [], 1)
  check(`## Summary\n\nWork.\n\n${trailer.toLowerCase()}`, [], [], 1)
  check(`Work.\n\n${generated}`, [], [], 1)
  check(`Work.\n\n${trailer}`, [], [], 1, { checkDashes: "false" })
})

test("body checks accept one Remaining line and refuse a Remaining section or a second line", () => {
  check("Tracks thomasluizon/orbit-tickets#1\n\nRemaining: none", [], [], 0)
  check("Tracks thomasluizon/orbit-tickets#1\n\nRemaining: Part 4 of 12; owner: the label", [], [], 0)
  check("The Remaining: text inside a sentence is no line.", [], [], 0)
  check("## Remaining\n\n- [ ] criterion (d)", [], [], 1)
  check("# Remaining\n\nnone", [], [], 1)
  check("### remaining\n\nnone", [], [], 1)
  check("Remaining: none\n\nRemaining: Part 4", [], [], 1)
  check("Remaining: none\nRemaining: none", [], [], 1)
  check("## Remaining\n\nRemaining: none", [], [], 1)
  check("## Remaining items\n\nnone", [], [], 0)
  const { stderr } = check("## Remaining\n\nx\n\nRemaining: a\nRemaining: b", [], [], 1)
  assert.match(stderr, /no Remaining section/)
  assert.match(stderr, /one `Remaining:` line/)
})

test("parity checks reject removed exemptions and require a specific justification", () => {
  const web = ["apps/web/components/control.tsx"]
  check("", [], web, 1)
  check("", [], [...web, "apps/mobile/components/control.tsx"], 0)
  check("", ["parity:exempt"], web, 1)
  check("## Parity\n\n\n## Test evidence\nplatform adapter", ["parity:exempt"], web, 1)
  check("## Parity\n\nThis is different.", ["parity:exempt"], web, 1)
  check("## Parity\n\nPlatform adapter.", ["parity:exempt"], web, 1)
  const justified = "## Parity\n\nPlatform adapter: BFF cookie handling.\n\n## Test evidence\nChecked."
  check(justified, ["parity:exempt"], web, 0)
  check(justified, [], web, 1)
  check("## Parity\n\nPlatform adapter: Radix Primitives on web.", ["parity:exempt"], web, 0)
  check("## Parity\n\nPlatform adapter: rn-primitives on Android.", ["parity:exempt"], web, 0)
  check("## Parity\n\nWeb proxy adapter: mobile has no Next.js proxy and no tunnel route.", ["parity:exempt"], web, 1)
  check("## Parity\n\nBFF vs direct API adapter.", ["parity:exempt"], web, 0)
})

test("every exported parity term satisfies the exemption gate", () => {
  const web = ["apps/web/components/control.tsx"]
  for (const term of parityExemptTerms) check(`## Parity\n\nDivergence: ${term}.`, ["parity:exempt"], web, 0)
})

test("a workflow-only PR can carry a label at creation without a UI exemption", () => {
  check("## Parity\n\nWorkflow-only change, no app code.", ["parity:exempt"], [
    ".github/workflows/test.yml", ".github/workflows/pr-metadata.yml",
  ], 0)
})

test("the API reader derives the PR number from the merge ref", () => {
  const directory = mkdtempSync(join(tmpdir(), "pr-metadata-reader-"))
  try {
    const reader = metadata.jobs.metadata.steps.find((step) => step.name === "Read current pull request text")
    const result = spawnSync("bash", ["-e", "-c", `gh() { [[ "$2" == "repos/example/repo/pulls/1050" ]] || return 88; printf '%s' '{"title":"Example","body":null,"labels":[]}'; }\nnode() { :; }\n${reader.run}`], {
      env: { ...process.env, GITHUB_REF: "refs/pull/1050/merge", GITHUB_REPOSITORY: "example/repo", RUNNER_TEMP: directory },
      encoding: "utf8",
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(readFileSync(join(directory, "pr-metadata.json"), "utf8")), { title: "Example", body: null, labels: [] })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { REPO_ROOT, T, check, root, same } from "./_harness.mjs"

const TOOL = "check-owner-names.mjs"
const OWNER = "thomasluizon"

/** A git repository under the fixture root whose origin names `name`, as a clone from GitHub does. */
const stageRepository = (label, name, files) => {
  const repository = join(root, "owner-sweep", label)
  mkdirSync(repository, { recursive: true })
  const git = (...args) => spawnSync("git", ["-C", repository, ...args], { encoding: "utf8" })
  git("init", "-q")
  git("remote", "add", "origin", `https://github.com/example/${name}.git`)
  for (const [path, content] of Object.entries(files)) {
    const target = join(repository, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
  git("add", "-A")
  return repository
}

const stageKept = (label, entries) => {
  const file = join(root, "owner-sweep", `${label}.json`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(entries))
  return file
}

const entry = (fields) => ({ repo: "*", reason: "a test reason", ...fields })
const issueLink = `https://github.com/${OWNER}/orbit-tickets/issues/12`
const issuePattern = `https://github\\.com/${OWNER}/[a-z-]+/issues`

// GitHub redirects these links after a transfer. It does not redirect the search behind `gh` with --label or --search.
const REDIRECTED_LINK = new RegExp(`https://github\\.com/${OWNER}/[A-Za-z0-9._<>-]+/(?:issues|pull|actions|blob|commit)/`, "g")
const OLD_CODE_REPOSITORY = new RegExp(`${OWNER}/(?:orbit-(?:ui-mobile|api|landing-page)|<repo>)`)

/** Each line of `texts` ({ [file]: text }) that names a code repository under the old owner outside a link, as file:line. */
const oldNamesIn = (texts) =>
  Object.entries(texts).flatMap(([file, content]) =>
    content
      .split("\n")
      .flatMap((text, index) => (OLD_CODE_REPOSITORY.test(text.replace(REDIRECTED_LINK, "")) ? [`${file}:${index + 1}`] : [])),
  )

/** The old names of CLAUDE.md and of the skill Markdown of the repository. */
const oldNamesInSkillText = () => {
  const skills = readdirSync(join(REPO_ROOT, ".claude", "skills"), { recursive: true })
    .filter((file) => file.endsWith(".md"))
    .map((file) => join(".claude", "skills", file))
  return oldNamesIn(Object.fromEntries(["CLAUDE.md", ...skills].map((file) => [file, readFileSync(join(REPO_ROOT, file), "utf8")])))
}

export const cases = () => {
  const command = `gh pr list --repo ${OWNER}/orbit-api --label parked`
  const link = `See https://github.com/${OWNER}/orbit-ui-mobile/pull/3334.`
  same("check-owner-names: a list command with the old owner is flagged", oldNamesIn({ "a.md": command }), ["a.md:1"])
  same("check-owner-names: a redirected link with the old owner is not flagged", oldNamesIn({ "a.md": link }), [])
  same("check-owner-names: a command beside a link on one line is flagged", oldNamesIn({ "a.md": `${link} and gh pr list --repo ${OWNER}/<repo>` }), ["a.md:1"])

  const oldNames = oldNamesInSkillText()
  T("check-owner-names: no skill text names a code repository under the old owner", oldNames.length === 0, oldNames.join(", "))

  const none = stageKept("none", [])
  const sweep = (name, repositories, kept, expect) => check(TOOL, name, ["--kept", kept, ...repositories], expect)

  const bare = stageRepository("bare", "orbit-ui-mobile", { "src/a.mjs": `const a = 1\nconst OWNER = "${OWNER}"\n`, "src/b.mjs": "const b = 2\n" })
  sweep("a hit that no entry keeps exits 1 and names the file and the line", [bare], none, { status: 1, stderr: /orbit-ui-mobile: src\/a\.mjs:2: const OWNER = "thomasluizon"[\s\S]*1 of 1 hits/ })

  const clean = stageRepository("clean", "orbit-ui-mobile", { "src/b.mjs": "const b = 2\n" })
  sweep("a repository with no hit passes", [clean], none, { status: 0, stdout: /0 hits, all kept/ })

  sweep("an entry with no pattern keeps each hit of its files", [bare], stageKept("file", [entry({ path: "src/a.mjs" })]), { status: 0, stdout: /1 hits, all kept/ })
  sweep("an entry for another file keeps nothing", [bare], stageKept("other-file", [entry({ path: "src/b.mjs" })]), { status: 1, stderr: /src\/a\.mjs:2/ })
  sweep("a ** glob crosses directories and matches none for **/", [bare], stageKept("glob", [entry({ path: "**/a.mjs" })]), { status: 0 })
  sweep("a * glob stays inside one directory", [bare], stageKept("star", [entry({ path: "*.mjs" })]), { status: 1, stderr: /src\/a\.mjs:2/ })

  const links = stageRepository("links", "orbit-ui-mobile", {
    "doc.md": `See ${issueLink} for the history.\n`,
    "mixed.md": `See ${issueLink} and run gh pr list --repo ${OWNER}/orbit-api.\n`,
  })
  const linkEntry = entry({ path: "**/*.md", pattern: issuePattern })
  const linked = sweep("a pattern entry keeps a link, and a bare name on the same line stays a hit", [links], stageKept("link", [linkEntry]), { status: 1, stderr: /mixed\.md:1: See[\s\S]*1 of 2 hits/ })
  T("check-owner-names: the kept link line is not listed", !/doc\.md/.test(linked.stderr), linked.stderr)
  sweep("two patterns together keep the whole line", [links], stageKept("two-patterns", [linkEntry, entry({ path: "**/*.md", pattern: `${OWNER}/orbit-api` })]), { status: 0 })

  const api = stageRepository("api", "orbit-api", { "infra/main.tf": `image = "ghcr.io/${OWNER}/orbit-api"\n` })
  sweep("the tool reads both repositories when it gets two", [clean, api], none, { status: 1, stderr: /orbit-api: infra\/main\.tf:1:[\s\S]*1 of 1 hits/ })
  sweep("an entry for one repository name keeps only that repository", [bare, api], stageKept("by-repo", [entry({ repo: "orbit-api", path: "**" })]), { status: 1, stderr: /orbit-ui-mobile: src\/a\.mjs:2/ })
  sweep("an entry for the repository name of the second path keeps its hits", [api], stageKept("api-kept", [entry({ repo: "orbit-api", path: "infra/*.tf" })]), { status: 0 })

  check(TOOL, "a path that is not a repository exits 2", ["--kept", none, join(root, "owner-sweep", "missing")], { status: 2, stderr: /missing repository path/ })
  check(TOOL, "no repository path exits 2", ["--kept", none], { status: 2, stderr: /give at least one repository path/ })
  check(TOOL, "an unknown flag exits 2", ["--bogus", clean], { status: 2, stderr: /unknown argument --bogus/ })
  check(TOOL, "a kept list that is missing exits 2", ["--kept", join(root, "owner-sweep", "no-such-list.json"), clean], { status: 2, stderr: /cannot read the kept list/ })
  sweep("an entry with no reason exits 2", [clean], stageKept("no-reason", [{ repo: "*", path: "**" }]), { status: 2, stderr: /needs a non-empty string reason/ })
  sweep("an entry with a pattern that is not a regular expression exits 2", [clean], stageKept("bad-pattern", [entry({ path: "**", pattern: "(" })]), { status: 2, stderr: /not a regular expression/ })
  check(TOOL, "--help exits 0", ["--help"], { status: 0, stdout: /usage: check-owner-names\.mjs/ })

  const shipped = join(REPO_ROOT, "tools", "owner-names-kept.json")
  const real = stageRepository("real", "orbit-ui-mobile", {
    "a.md": `Run gh issue list --repo ${OWNER}/orbit-tickets and read ${issueLink}.\n`,
    "tools/__tests__/x.mjs": `const OWNER = "${OWNER}"\n`,
    "src/c.mjs": `const IMAGE = "ghcr.io/${OWNER}/orbit-web"\n`,
  })
  check(TOOL, "the kept list of the repository keeps doc text and test data and refuses a GHCR path", ["--kept", shipped, real], { status: 1, stderr: /src\/c\.mjs:1:[\s\S]*1 of 3 hits/ })
}

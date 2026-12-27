import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

// orbit-habits/orbit-tickets#2379: each pull request and each daily sweep fails on an unused file, export or package, a new copied
// block and a retired name, so no sweep waits for an order of the owner. Each case runs the real program on a real git repository.
const tool = join(dirname(fileURLToPath(import.meta.url)), "hygiene.mjs")
const scratch = mkdtempSync(join(tmpdir(), "hygiene-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

// The name is cut in two, so this file holds no retired name of its own.
const RETIRED = "Supa" + "base"
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Orbit", "-c", "user.email=factory@useorbit.org", ...args], { cwd, encoding: "utf8" })

/** A repository with these files, committed on main. */
function repository(name, files) {
  const dir = join(scratch, name)
  mkdirSync(dir, { recursive: true })
  git(dir, "init", "-q", "--initial-branch=main")
  write(dir, files)
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "-m", "start")
  return dir
}

function write(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
}

function hygiene(dir, ...args) {
  const result = spawnSync("node", [tool, "--repo", dir, ...args], { encoding: "utf8" })
  return { code: result.status, hits: result.stdout.split("\n").filter((line) => /^\S.*:\d+/.test(line) && !/ hits in /.test(line)), output: result.stdout + result.stderr }
}

const app = {
  "package.json": JSON.stringify({ name: "fixture", private: true, type: "module", main: "index.mjs" }),
  "index.mjs": 'import { greet } from "./greet.mjs"\nconsole.log(greet("Orbit"))\n',
  "greet.mjs": "export const greet = (name) => `Hello, ${name}`\n",
  "README.md": "# Fixture\n\nThe habits live in orbit-api.\n",
}

/** A block of code that is long enough to count as a copy. */
const block = (name) =>
  `export function ${name}(items) {\n${Array.from({ length: 36 }, (_, index) => `  const value${index} = items.map((item) => item * ${index + 2}).filter((item) => item % ${index + 3} !== 0).length\n`).join("")}  return value0 + value35\n}\n`

test("a clean repository has no hit", () => {
  const dir = repository("clean", app)
  const { code, hits, output } = hygiene(dir)
  assert.deepEqual(hits, [], output)
  assert.equal(code, 0)
})

test("a repository with one unused file and one retired name fails with those two hits", () => {
  const dir = repository("planted", {
    ...app,
    "lonely.mjs": "export const lonely = 1\n",
    "README.md": `# Fixture\n\nThe habits live in orbit-api.\nThe old rows came from ${RETIRED}.\n`,
  })
  const { code, hits, output } = hygiene(dir)
  assert.equal(code, 1, output)
  assert.deepEqual(hits.sort(), [`retired name README.md:4 ${RETIRED}`, "unused file lonely.mjs:1 lonely.mjs"])
})

test("a pull request that adds a file that nothing imports, or a line with a retired name, fails", () => {
  const dir = repository("pull-request", app)
  git(dir, "switch", "-q", "-c", "feature/more")
  write(dir, { "draft.mjs": "export const draft = 2\n", "greet.mjs": `export const greet = (name) => \`Hello, \${name}\`\n// Read from ${RETIRED}.\n` })
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "-m", "more")
  const { code, hits, output } = hygiene(dir, "--base", "main")
  assert.equal(code, 1, output)
  assert.deepEqual(hits.sort(), [`retired name greet.mjs:2 ${RETIRED}`, "unused file draft.mjs:1 draft.mjs"])
})

test("a copy counts on a pull request only between two files that shared none on the base, and the sweep counts each one", () => {
  const dir = repository("copies", {
    ...app,
    "index.mjs": 'import { greet } from "./greet.mjs"\nimport { sumA } from "./a.mjs"\nimport { sumB } from "./b.mjs"\nconsole.log(greet("Orbit"), sumA([1]), sumB([2]))\n',
    "a.mjs": block("sumA"),
    "b.mjs": block("sumB"),
  })
  git(dir, "switch", "-q", "-c", "feature/copy")
  write(dir, {
    "a.mjs": `${block("sumA")}// The first copy keeps its place.\n`,
    "c.mjs": block("sumC"),
    "index.mjs": 'import { greet } from "./greet.mjs"\nimport { sumA } from "./a.mjs"\nimport { sumB } from "./b.mjs"\nimport { sumC } from "./c.mjs"\nconsole.log(greet("Orbit"), sumA([1]), sumB([2]), sumC([3]))\n',
  })
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "-m", "copy")

  const pull = hygiene(dir, "--base", "main")
  assert.equal(pull.code, 1, pull.output)
  assert.ok(pull.hits.length > 0 && pull.hits.every((hit) => hit.startsWith("copied block ") && hit.includes("c.mjs")), pull.output)

  const sweep = hygiene(dir)
  assert.ok(sweep.hits.some((hit) => /copied block [ab]\.mjs:\d+ \d+ lines also in [ab]\.mjs/.test(hit)), sweep.output)
})

test("a .NET repository fails on a .cs file that no project compiles and on a .md or .mjs file that nothing names", () => {
  const dir = repository("dotnet", {
    "Api.slnx": '<Solution><Project Path="src/Api/Api.csproj" /></Solution>\n',
    "src/Api/Api.csproj": '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><Compile Include="..\\..\\tests\\Shared\\Clock.cs" /><EmbeddedResource Include="Content\\*.md" /></ItemGroup></Project>\n',
    "src/Api/Program.cs": "namespace Api;\n",
    "src/Api/Content/streaks.md": "# Streaks\n",
    "tests/Shared/Clock.cs": "namespace Api;\n",
    "tests/Shared/Lost.cs": "namespace Api;\n",
    "docs/plan.md": "See [notes](notes.md).\n",
    "docs/notes.md": "# Notes\n",
    "docs/orphan.md": "# Orphan\n",
    "tools/check.mjs": "console.log(1)\n",
    "tools/stray.mjs": "console.log(2)\n",
    "lefthook.yml": "pre-commit:\n  commands:\n    check:\n      run: node tools/check.mjs\n",
    "README.md": "Read docs/plan.md.\n",
  })
  const { code, hits, output } = hygiene(dir)
  assert.equal(code, 1, output)
  assert.deepEqual(hits.sort(), ["file no project compiles tests/Shared/Lost.cs:1", "file nothing names docs/orphan.md:1", "file nothing names tools/stray.mjs:1"])
})

test("a worktree of orbit-ui-mobile skips its own tools/retired-names.json", () => {
  const dir = repository("worktree", {
    ...app,
    "package.json": JSON.stringify({ name: "fixture", private: true, type: "module", main: "index.mjs", scripts: { hygiene: "node tools/hygiene.mjs" } }),
    "tools/hygiene.mjs": "export const marker = 1\n",
    "tools/retired-names.json": readFileSync(join(dirname(tool), "retired-names.json"), "utf8"),
  })
  const { code, hits, output } = hygiene(dir)
  assert.deepEqual(hits, [], output)
  assert.equal(code, 0)
})

test("orbit-ui-mobile has no hygiene hit", () => {
  const { code, hits, output } = hygiene(join(dirname(tool), ".."))
  assert.deepEqual(hits, [], output)
  assert.equal(code, 0)
})

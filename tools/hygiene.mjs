#!/usr/bin/env node
/**
 * The hygiene of one repository, so no sweep has to wait for an order of the owner.
 *
 * - A tracked line that matches a name of `tools/retired-names.json`.
 * - A JavaScript repository: a file, an export or a package that nothing reads (Knip, https://knip.dev), and a copied block of
 *   at least COPY_LINES lines (jscpd, https://github.com/kucherenko/jscpd). With a base, a copy counts only between two files that
 *   shared no copy on the base, so an edit inside an old copy passes and the daily sweep reports the old ones.
 * - A .NET repository: a `.cs` file that no project compiles, and a `.md` or `.mjs` file that no other file names.
 *
 *   node tools/hygiene.mjs [--repo <dir>] [--base <ref>]
 *
 * It prints each hit as `<check> <path>:<line> <detail>` and exits 1 when there is one. orbit-api and orbit-landing-page run it from a
 * checkout of this repository, so it imports nothing outside of Node.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
export const RETIRED_NAMES = join(HERE, "retired-names.json")
export const COPY_LINES = 30
const COPY_FORMATS = "javascript,typescript,jsx,tsx,astro"
const CODE = /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|astro)$/
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|ttf|otf|woff2?|mp3|mp4|mov|webm|glb|gltf|bin|zip|gz|jar|keystore|p12|pdf|dll|so|dylib|riv|lottie)$/i
/** Files that a person or GitHub opens by their place, so no other file has to name them. */
const READ_BY_PLACE = /(^|\/)(README|AGENTS|CLAUDE|CONTRIBUTING|SECURITY|CHANGELOG|LICENSE|CODE_OF_CONDUCT|CODING_STANDARDS|TESTING)\.md$|^\.github\/|(^|\/)SKILL\.md$/
/** The Knip issue kinds that this check fails on: https://knip.dev/reference/issue-types */
const KNIP_KINDS = { files: "unused file", dependencies: "unused dependency", devDependencies: "unused dev dependency", optionalPeerDependencies: "unused peer dependency", exports: "unused export", types: "unused exported type", nsExports: "unused export", nsTypes: "unused exported type" }

const git = (repo, ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 })
const tracked = (repo) => git(repo, "ls-files", "-z").split("\0").filter((file) => file && isFile(join(repo, file)))
const isFile = (path) => existsSync(path) && statSync(path).isFile()

/** The text of a tracked file, or null for a binary or a large file. */
function textOf(repo, file) {
  if (BINARY.test(file) || statSync(join(repo, file)).size > 8 << 20) return null
  const text = readFileSync(join(repo, file), "utf8")
  return text.includes("\0") ? null : text
}

export const readRetired = (file = RETIRED_NAMES) => JSON.parse(readFileSync(file, "utf8")).names

/** Each tracked line that holds a retired name. The list itself is the one file that names them all. */
export function retiredHits(repo, names = readRetired()) {
  const ownList = isFile(join(repo, "tools", "hygiene.mjs")) ? resolve(repo, "tools", "retired-names.json") : RETIRED_NAMES
  const patterns = names.map(({ name, pattern, flags = "" }) => ({ name, test: new RegExp(pattern, flags.replace("g", "")) }))
  const hits = []
  for (const file of tracked(repo)) {
    if (resolve(repo, file) === ownList) continue
    const text = textOf(repo, file)
    if (text === null) continue
    text.split(/\r?\n/).forEach((line, index) => {
      for (const { name, test } of patterns) if (test.test(line)) hits.push({ check: "retired name", path: file, line: index + 1, detail: name })
    })
  }
  return hits
}

/** The program of a package: from the repository, or from this checkout when the repository has none. */
function binary(repo, name) {
  for (const root of [repo, resolve(HERE, "..")]) {
    const path = join(root, "node_modules", ".bin", name)
    if (existsSync(path)) return path
  }
  throw new Error(`${name} is not installed: run npm ci in ${repo} or in ${resolve(HERE, "..")}`)
}

function run(program, args, cwd) {
  const result = spawnSync(program, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, NO_COLOR: "1" } })
  if (result.error) throw result.error
  return result
}

/** Each file, export and package that nothing reads. `fix` lets Knip delete the files and the exports first. */
export function unusedHits(repo, { fix = false } = {}) {
  const knip = binary(repo, "knip")
  if (fix) run(knip, ["--fix", "--fix-type", "files,exports,types", "--allow-remove-files", "--no-progress", "--reporter", "json"], repo)
  const result = run(knip, ["--no-progress", "--reporter", "json"], repo)
  const start = result.stdout.indexOf("{")
  if (start < 0) throw new Error(`knip did not run: ${(result.stderr || result.stdout).trim().slice(-1500)}`)
  const report = JSON.parse(result.stdout.slice(start))
  const hits = []
  for (const issue of report.issues ?? []) {
    for (const [kind, label] of Object.entries(KNIP_KINDS)) {
      for (const item of issue[kind] ?? []) hits.push({ check: label, path: issue.file, line: item.line ?? 1, detail: item.name })
    }
  }
  return hits
}

const pairOf = (clone) => [clone.firstFile.name, clone.secondFile.name].map((name) => name.replace(/^\.\//, "")).sort().join("\0")

/** The copies of at least COPY_LINES lines of the code in `dir`, found by the jscpd of `repo`. */
function clonesIn(repo, dir, config) {
  const output = mkdtempSync(join(tmpdir(), "orbit-jscpd-"))
  try {
    const args = ["--min-lines", String(COPY_LINES), "--format", COPY_FORMATS, "--reporters", "json", "--output", output, "--exit-code=0", "--silent"]
    if (config) args.push("--config", config)
    const result = run(binary(repo, "jscpd"), [...args, "."], dir)
    const report = join(output, "jscpd-report.json")
    if (!existsSync(report)) {
      if (/no files|analyzed 0/i.test(`${result.stdout}${result.stderr}`)) return []
      throw new Error(`jscpd did not run: ${(result.stderr || result.stdout).trim().slice(-1500)}`)
    }
    return JSON.parse(readFileSync(report, "utf8")).duplicates ?? []
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
}

/** The code files of one commit, in a folder of their own. */
function codeOf(repo, commit) {
  const folder = mkdtempSync(join(tmpdir(), "orbit-base-"))
  const files = git(repo, "ls-tree", "-r", "-z", "--name-only", commit).split("\0").filter((file) => CODE.test(file))
  for (let index = 0; index < files.length; index += 500) {
    const archive = spawnSync("git", ["archive", "--format=tar", commit, "--", ...files.slice(index, index + 500)], { cwd: repo, maxBuffer: 1 << 30 })
    if (archive.status !== 0) throw new Error(`git archive ${commit}: ${archive.stderr}`)
    const unpack = spawnSync("tar", ["-x", "-C", folder], { input: archive.stdout })
    if (unpack.status !== 0) throw new Error(`tar: ${unpack.stderr}`)
  }
  return folder
}

/** The copied blocks of the repository. With a base, only a copy between two files that shared none there. */
export function copyHits(repo, { base = null } = {}) {
  const config = existsSync(join(repo, ".jscpd.json")) ? join(repo, ".jscpd.json") : null
  let clones = clonesIn(repo, repo, config)
  if (base) {
    const commit = spawnSync("git", ["merge-base", base, "HEAD"], { cwd: repo, encoding: "utf8" }).stdout.trim() || git(repo, "rev-parse", base).trim()
    const folder = codeOf(repo, commit)
    try {
      const before = new Set(clonesIn(repo, folder, config).map(pairOf))
      clones = clones.filter((clone) => !before.has(pairOf(clone)))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }
  return clones.map((clone) => ({
    check: "copied block",
    path: clone.secondFile.name.replace(/^\.\//, ""),
    line: clone.secondFile.start,
    detail: `${clone.lines} lines also in ${clone.firstFile.name.replace(/^\.\//, "")}:${clone.firstFile.start}`,
  }))
}

/** A glob of a project or a workflow as a regular expression of a path end. */
function globTest(glob) {
  let source = ""
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]
    if (char === "*" && glob[index + 1] === "*") {
      source += glob[index + 2] === "/" ? "(?:.*/)?" : ".*"
      index += glob[index + 2] === "/" ? 2 : 1
    } else if (char === "*") source += "[^/]*"
    else if (char === "{") source += "(?:"
    else if (char === "}") source += ")"
    else if (char === ",") source += "|"
    else source += char.replace(/[.+?^$()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`(?:^|/)${source}$`)
}

/** Each `.cs` file that no project compiles, and each `.md` or `.mjs` file that no other tracked file names. */
export function unnamedHits(repo) {
  const files = tracked(repo)
  const texts = new Map()
  for (const file of files) {
    const text = textOf(repo, file)
    if (text !== null) texts.set(file, text.replaceAll("\\", "/"))
  }
  const projects = files.filter((file) => file.endsWith(".csproj"))
  const projectDirs = new Set(projects.map((file) => posix.dirname(file)))
  const compiled = projects.flatMap((project) =>
    [...(texts.get(project) ?? "").matchAll(/<Compile\s+Include="([^"]+)"/g)].map(([, include]) => globTest(posix.normalize(posix.join(posix.dirname(project), include)))),
  )
  const inProject = (file) => {
    for (let dir = posix.dirname(file); ; dir = posix.dirname(dir)) {
      if (projectDirs.has(dir)) return true
      if (dir === "." || dir === "/") return false
    }
  }
  const globs = [...new Set([...texts.values()].flatMap((text) => text.match(/[\w.\-/{},]*\*[\w.\-/*{},]*\.(?:md|mjs)\b/g) ?? []))].map(globTest)
  const named = (file) => {
    const name = basename(file)
    for (const [other, text] of texts) if (other !== file && text.includes(name)) return true
    return globs.some((test) => test.test(file))
  }
  const hits = []
  for (const file of files) {
    if (file.endsWith(".cs") && !inProject(file) && !compiled.some((test) => test.test(file))) hits.push({ check: "file no project compiles", path: file, line: 1, detail: "" })
    if (/\.(md|mjs)$/.test(file) && !READ_BY_PLACE.test(file) && !named(file)) hits.push({ check: "file nothing names", path: file, line: 1, detail: "" })
  }
  return hits
}

const isDotnet = (repo) => readdirSync(repo).some((name) => /\.(slnx|sln)$/.test(name))
const isJavaScript = (repo) => existsSync(join(repo, "package.json"))

/** Every hit of the repository. */
export function hygiene(repo, { base = null, fix = false, names } = {}) {
  const root = git(repo, "rev-parse", "--show-toplevel").trim()
  const list = isFile(join(root, "tools", "hygiene.mjs")) && isFile(join(root, "tools", "retired-names.json")) ? join(root, "tools", "retired-names.json") : RETIRED_NAMES
  return [
    ...retiredHits(root, names ?? readRetired(list)),
    ...(isJavaScript(root) ? [...unusedHits(root, { fix }), ...copyHits(root, { base })] : []),
    ...(isDotnet(root) ? unnamedHits(root) : []),
  ]
}

export const lineOf = ({ check, path, line, detail }) => `${check} ${path}:${line}${detail ? ` ${detail}` : ""}`

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = (name) => {
    const index = process.argv.indexOf(name)
    return index > 0 ? process.argv[index + 1] : null
  }
  const repo = resolve(option("--repo") ?? resolve(HERE, ".."))
  const hits = hygiene(repo, { base: option("--base") })
  for (const hit of hits) console.log(lineOf(hit))
  if (hits.length > 0) console.log(`\n${hits.length} hits in ${basename(repo)}. Delete what nothing reads, move a copy into one shared place, and write the current name.`)
  process.exit(hits.length > 0 ? 1 : 0)
}

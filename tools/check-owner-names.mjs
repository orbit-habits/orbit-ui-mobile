#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { escapeRegex } from "./lib/escape-regex.mjs"

const USAGE = `usage: check-owner-names.mjs [--kept <file>] <repository>...

  Searches each repository with git grep for the old owner name, and fails for each hit
  that the kept list does not keep. Run it after a repository transfer.

  --kept <file>  the kept list (default: owner-names-kept.json beside this script)
  --help, -h     print this usage and exit 0

  Each entry of the kept list has repo (a repository name or *), path (a glob: * and ? stay
  inside a directory, ** crosses directories), an optional pattern (a regular expression) and a
  reason. An entry with no pattern keeps every hit of the files that its path matches. An entry
  with a pattern removes each match of the pattern from the hit line. The hit stays when the
  owner name is still in the line.

exit codes: 0 every hit is kept, 1 a hit that no entry keeps, 2 usage error`

const SEARCHED = "thomasluizon"
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const DEFAULT_KEPT = join(SCRIPT_DIR, "owner-names-kept.json")
const MAX_SHOWN_LINE = 160

const usageError = (message) => {
  console.error(`check-owner-names: ${message}\n\n${USAGE}`)
  process.exit(2)
}

/** A path glob as a regular expression: `**` crosses directories, `*` and `?` stay in one. */
export const globToRegExp = (glob) => {
  let source = ""
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index]
    if (character === "*" && glob[index + 1] === "*") {
      if (glob[index + 2] === "/") {
        source += "(?:.*/)?"
        index += 2
      } else {
        source += ".*"
        index += 1
      }
    } else if (character === "*") {
      source += "[^/]*"
    } else if (character === "?") {
      source += "[^/]"
    } else {
      source += escapeRegex(character)
    }
  }
  return new RegExp(`^${source}$`)
}

/** The entries of the kept list, checked and compiled. Throws a message for an entry that is not valid. */
export const loadKept = (file) => {
  let parsed
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    throw new Error(`cannot read the kept list ${file}: ${error.message}`)
  }
  if (!Array.isArray(parsed)) throw new Error(`the kept list ${file} must be an array`)
  return parsed.map((entry, index) => {
    const where = `entry ${index} of ${file}`
    for (const key of ["repo", "path", "reason"]) {
      if (typeof entry?.[key] !== "string" || entry[key].trim() === "") throw new Error(`${where} needs a non-empty string ${key}`)
    }
    if (entry.pattern !== undefined && (typeof entry.pattern !== "string" || entry.pattern === "")) throw new Error(`${where} has a pattern that is not a non-empty string`)
    let pattern = null
    if (entry.pattern !== undefined) {
      try {
        pattern = new RegExp(entry.pattern, "g")
      } catch (error) {
        throw new Error(`${where} has a pattern that is not a regular expression: ${error.message}`)
      }
    }
    return { repo: entry.repo, path: globToRegExp(entry.path), pattern }
  })
}

/** True when the entries keep the whole line: each pattern match goes out, and the owner name must be gone. */
export const isKept = (entries, repo, path, text) => {
  let rest = text
  for (const entry of entries) {
    if (entry.repo !== "*" && entry.repo !== repo) continue
    if (!entry.path.test(path)) continue
    if (!entry.pattern) return true
    entry.pattern.lastIndex = 0
    rest = rest.replace(entry.pattern, "")
  }
  return !rest.includes(SEARCHED)
}

const git = (repository, args) => spawnSync("git", ["-C", repository, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })

/** The repository name: the last segment of the origin URL, else the directory name. */
const repositoryName = (repository) => {
  const origin = git(repository, ["remote", "get-url", "origin"])
  const url = origin.status === 0 ? origin.stdout.trim() : ""
  const fromUrl = basename(url.replace(/[\\/]+$/, "")).replace(/\.git$/, "")
  return fromUrl || basename(resolve(repository))
}

/** Each hit of one repository as { path, line, text }. Throws a message when git fails. */
const hitsOf = (repository) => {
  const result = git(repository, ["grep", "--no-color", "-n", "-I", "-z", "--full-name", "-e", SEARCHED])
  if (result.error) throw new Error(`cannot run git in ${repository}: ${result.error.message}`)
  if (result.status === 1) return []
  if (result.status !== 0) throw new Error(`git grep failed in ${repository}: ${result.stderr.trim()}`)
  const hits = []
  for (const record of result.stdout.split("\n")) {
    if (record === "") continue
    // With -z each record is path NUL line NUL text.
    const first = record.indexOf("\0")
    const second = record.indexOf("\0", first + 1)
    if (first < 0 || second < 0) throw new Error(`unexpected git grep record in ${repository}: ${record.slice(0, 80)}`)
    hits.push({ path: record.slice(0, first), line: Number(record.slice(first + 1, second)), text: record.slice(second + 1) })
  }
  return hits
}

const args = process.argv.slice(2)
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE)
  process.exit(0)
}
let keptFile = DEFAULT_KEPT
const repositories = []
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--kept") {
    const value = args[index + 1]
    if (!value) usageError("--kept requires a file")
    keptFile = resolve(value)
    index += 1
  } else if (args[index].startsWith("-")) {
    usageError(`unknown argument ${args[index]}`)
  } else {
    repositories.push(args[index])
  }
}
if (repositories.length === 0) usageError("give at least one repository path")

let kept
const unkept = []
let total = 0
try {
  kept = loadKept(keptFile)
  for (const repository of repositories) {
    if (!existsSync(repository)) throw new Error(`missing repository path: ${repository}`)
    const name = repositoryName(repository)
    for (const hit of hitsOf(repository)) {
      total += 1
      if (!isKept(kept, name, hit.path, hit.text)) unkept.push({ repo: name, ...hit })
    }
  }
} catch (error) {
  usageError(error.message)
}

for (const hit of unkept) {
  const text = hit.text.trim()
  console.error(`${hit.repo}: ${hit.path}:${hit.line}: ${text.length > MAX_SHOWN_LINE ? `${text.slice(0, MAX_SHOWN_LINE)}...` : text}`)
}
if (unkept.length > 0) {
  console.error(`check-owner-names: ${unkept.length} of ${total} hits are not on the kept list. Fix the name, or add a kept entry with a reason.`)
  process.exit(1)
}
console.log(`check-owner-names: ${total} hits, all kept, in ${repositories.length} ${repositories.length === 1 ? "repository" : "repositories"}`)

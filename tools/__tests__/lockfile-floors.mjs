import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { REPO_ROOT, T, same } from "./_harness.mjs"

// One row per package: [from, floor]. A copy fails when its version is at least `from` and below `floor`. A null `from`
// means every version below the floor fails.
// cross-spawn 7.1.2 sits above the fix of GHSA-ghv9-86vm-4v8m and GHSA-m6qr-m48x-3xhh (7.1.0) and
// of GHSA-w3gc-668g-rf8f (7.1.1), and it repairs the batch-file regression of 7.1.1.
// glob 14.0.6 fixes GHSA-qxr8-q827-836c (range 13.0.5 to 14.0.5).
// minimatch 11.0.10 fixes GHSA-cf2h-pxjq-68xw, GHSA-hqmv-qgp3-jx75, GHSA-c859-jr93-m5j4 (range from 7.4.0) and
// GHSA-3924-r96c-gp9w (11.0.6 to 11.0.9). The 3.x copies under eslint sit below every range and pass.
const FLOORS = { "cross-spawn": [null, "7.1.2"], glob: ["13.0.5", "14.0.6"], minimatch: ["7.4.0", "11.0.10"] }

// A tracked lockfile that the guard must read. An empty or short file list cannot pass.
const REQUIRED_LOCKFILES = ["package-lock.json", "evals/astra/package-lock.json", "tools/react-doctor-gate/package-lock.json"]
const GITHUB_MANIFEST = /^\.github\/(?:.+\/)?(?:package\.json|package-lock\.json|Cargo\.toml|go\.mod)$/

/** Every path under `.github/` that Dependabot refuses to update because its ecosystem is not `github-actions`. */
export const findGithubManifests = (paths) => paths.filter((path) => GITHUB_MANIFEST.test(path))

const parts = (version) => version.split(/[-+]/)[0].split(".").map(Number)

/** True when `version` sorts below `floor`, comparing major, minor and patch. */
export const isBelow = (version, floor) => {
  const [a, b, c] = parts(version)
  const [x, y, z] = parts(floor)
  if (a !== x) return a < x
  if (b !== y) return b < y
  return c < z
}

/** Every `packages` entry of a lockfile whose key ends in node_modules/<name> and whose version is under the floor. */
export const findBelowFloor = (lock, floors = FLOORS) => {
  const found = []
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    for (const [name, [from, floor]] of Object.entries(floors)) {
      if (key !== `node_modules/${name}` && !key.endsWith(`/node_modules/${name}`)) continue
      if (typeof entry.version !== "string" || (!(from && isBelow(entry.version, from)) && isBelow(entry.version, floor))) {
        found.push(`${key} ${entry.version}`)
      }
    }
  }
  return found
}

const lockOf = (name, version, key = `node_modules/${name}`) => ({ packages: { "": {}, [key]: { version } } })

export const cases = () => {
  same("a copy at 7.0.6 fails", findBelowFloor(lockOf("cross-spawn", "7.0.6")), ["node_modules/cross-spawn 7.0.6"])
  same("a copy at 7.1.0 fails", findBelowFloor(lockOf("cross-spawn", "7.1.0")), ["node_modules/cross-spawn 7.1.0"])
  same("a copy at 7.1.1 fails", findBelowFloor(lockOf("cross-spawn", "7.1.1")), ["node_modules/cross-spawn 7.1.1"])
  same(
    "a nested old copy fails",
    findBelowFloor(lockOf("cross-spawn", "7.0.6", "node_modules/execa/node_modules/cross-spawn")),
    ["node_modules/execa/node_modules/cross-spawn 7.0.6"],
  )
  same("a copy at 7.1.2 passes", findBelowFloor(lockOf("cross-spawn", "7.1.2")), [])
  same("a copy at 7.10.0 passes", findBelowFloor(lockOf("cross-spawn", "7.10.0")), [])
  same("a copy at 8.0.0 passes", findBelowFloor(lockOf("cross-spawn", "8.0.0")), [])
  same("a copy at 6.0.5 fails", findBelowFloor(lockOf("cross-spawn", "6.0.5")), ["node_modules/cross-spawn 6.0.5"])
  same("glob 13.0.7 fails", findBelowFloor(lockOf("glob", "13.0.7")), ["node_modules/glob 13.0.7"])
  same("glob 14.0.3 fails", findBelowFloor(lockOf("glob", "14.0.3")), ["node_modules/glob 14.0.3"])
  same("glob 13.0.4 passes", findBelowFloor(lockOf("glob", "13.0.4")), [])
  same("glob 14.0.6 passes", findBelowFloor(lockOf("glob", "14.0.6")), [])
  same("glob 14.0.7 passes", findBelowFloor(lockOf("glob", "14.0.7")), [])
  same("minimatch 7.4.0 fails", findBelowFloor(lockOf("minimatch", "7.4.0")), ["node_modules/minimatch 7.4.0"])
  same("minimatch 11.0.8 fails", findBelowFloor(lockOf("minimatch", "11.0.8")), ["node_modules/minimatch 11.0.8"])
  same("minimatch 11.0.9 fails", findBelowFloor(lockOf("minimatch", "11.0.9")), ["node_modules/minimatch 11.0.9"])
  same(
    "a nested affected minimatch copy fails",
    findBelowFloor(lockOf("minimatch", "11.0.8", "node_modules/eslint/node_modules/minimatch")),
    ["node_modules/eslint/node_modules/minimatch 11.0.8"],
  )
  same("minimatch 3.1.5 passes", findBelowFloor(lockOf("minimatch", "3.1.5")), [])
  same("minimatch 11.0.10 passes", findBelowFloor(lockOf("minimatch", "11.0.10")), [])
  same("a package with a similar name passes", findBelowFloor(lockOf("not-cross-spawn", "1.0.0", "node_modules/not-cross-spawn")), [])
  same(
    "findGithubManifests flags package.json, package-lock.json, Cargo.toml and go.mod under .github/",
    findGithubManifests([
      ".github/package.json",
      ".github/tool/package-lock.json",
      ".github/actions/check/Cargo.toml",
      ".github/go.mod",
      ".github/workflows/guards.yml",
      ".github/scripts/not-package.json",
      "tools/react-doctor-gate/package-lock.json",
    ]),
    [".github/package.json", ".github/tool/package-lock.json", ".github/actions/check/Cargo.toml", ".github/go.mod"],
  )

  const githubManifests = findGithubManifests(
    execFileSync("git", ["ls-files", "--", ".github"], { cwd: REPO_ROOT, encoding: "utf8" }).split("\n").filter(Boolean),
  )
  T(
    "no package.json, package-lock.json, Cargo.toml or go.mod is tracked under .github/",
    githubManifests.length === 0,
    `${githubManifests.join(", ")} (Dependabot accepts only github-actions under .github/: https://github.com/dependabot/dependabot-core/issues/15721)`,
  )

  const tracked = execFileSync("git", ["ls-files", "--", "package-lock.json", "**/package-lock.json"], { cwd: REPO_ROOT, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
  const missing = REQUIRED_LOCKFILES.filter((file) => !tracked.includes(file))
  same("git ls-files lists the three lockfiles that the floors read", missing, [])

  for (const file of tracked) {
    const below = findBelowFloor(JSON.parse(readFileSync(join(REPO_ROOT, file), "utf8")))
    T(`${file} locks no copy of ${Object.keys(FLOORS).join(", ")} below its floor`, below.length === 0, below.join(", "))
  }
  const reactDoctorLock = JSON.parse(readFileSync(join(REPO_ROOT, "tools/react-doctor-gate/package-lock.json"), "utf8"))
  same(
    "tools/react-doctor-gate/package-lock.json fails the floor when its cross-spawn drops below 7.1.2",
    findBelowFloor({
      ...reactDoctorLock,
      packages: {
        ...reactDoctorLock.packages,
        "node_modules/cross-spawn": { ...reactDoctorLock.packages["node_modules/cross-spawn"], version: "7.1.1" },
      },
    }),
    ["node_modules/cross-spawn 7.1.1"],
  )
}

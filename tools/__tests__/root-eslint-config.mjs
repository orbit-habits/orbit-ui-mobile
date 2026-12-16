import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { REPO_ROOT, T, root, same } from "./_harness.mjs"

const ROOT_CONFIG = /^eslint\.config\.[^/]+$/

const git = (cwd, ...args) => {
  const result = spawnSync("git", ["-c", "user.email=gate@orbit.test", "-c", "user.name=Orbit Gate", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`)
  return result.stdout
}

/** Every tracked file at the top of the repository that ESLint reads as a flat config. */
export const rootConfigs = (cwd) => git(cwd, "ls-files").split("\n").filter((file) => ROOT_CONFIG.test(file))

const fixture = (name, files) => {
  const directory = join(root, "root-eslint-config", name)
  mkdirSync(directory, { recursive: true })
  git(directory, "init", "-q")
  for (const file of files) {
    mkdirSync(join(directory, file, ".."), { recursive: true })
    writeFileSync(join(directory, file), "export default []\n")
  }
  git(directory, "add", "-A")
  return directory
}

export const cases = () => {
  same("a root eslint.config.mjs fails", rootConfigs(fixture("mjs", ["eslint.config.mjs"])), ["eslint.config.mjs"])
  same("a root eslint.config.js fails", rootConfigs(fixture("js", ["eslint.config.js"])), ["eslint.config.js"])
  same("a root eslint.config.ts fails", rootConfigs(fixture("ts", ["eslint.config.ts"])), ["eslint.config.ts"])
  same("a workspace eslint.config.mjs passes", rootConfigs(fixture("workspace", ["apps/web/eslint.config.mjs"])), [])
  same("a tracked root file that is not a config passes", rootConfigs(fixture("other", ["package.json", "eslint-rules.mjs"])), [])
  same("an untracked root eslint.config.js passes", (() => {
    const directory = fixture("untracked", ["package.json"])
    writeFileSync(join(directory, "eslint.config.js"), "export default []\n")
    return rootConfigs(directory)
  })(), [])
  T("the repository tracks no root eslint.config file", rootConfigs(REPO_ROOT).length === 0, rootConfigs(REPO_ROOT).join(", "))
}

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const SELF = "tools/stale-line-sweep.test.mjs"

const trackedFiles = () =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 27 })
    .split("\0")
    .filter((file) => file && existsSync(join(ROOT, file)) && statSync(join(ROOT, file)).isFile())

const readText = (path) => readFileSync(join(ROOT, path), "utf8")

test("no two tracked TypeScript or JavaScript source or test files share identical bytes", () => {
  const code = /^(apps|packages|eslint-rules|tools|factory)\/.*\.(ts|tsx|js|mjs|cjs)$/
  const byHash = new Map()
  for (const file of trackedFiles()) {
    if (!code.test(file) || file.includes("/__generated__/")) continue
    const bytes = readFileSync(join(ROOT, file))
    if (bytes.length === 0) continue
    const hash = createHash("sha256").update(bytes).digest("hex")
    const group = byHash.get(hash) ?? []
    group.push(file)
    byHash.set(hash, group)
  }
  const duplicates = [...byHash.values()].filter((group) => group.length > 1)
  assert.deepEqual(duplicates, [])
})

test("every concrete path in sonar-project.properties, vitest, eslint-rules and check-gradients exists", () => {
  const missing = []
  const sonar = readText("sonar-project.properties")
  for (const raw of sonar.split(/\r?\n/)) {
    const line = raw.trim().replace(/\\$/, "").replace(/,$/, "").trim()
    if (!line || line.startsWith("#") || line.startsWith("sonar.javascript.lcov.reportPaths=")) continue
    const value = line.includes("=") ? line.slice(line.indexOf("=") + 1).trim() : line
    for (const part of value.split(",").map((item) => item.trim()).filter(Boolean)) {
      if (part.includes("*") || !part.includes("/")) continue
      if (!existsSync(join(ROOT, part))) missing.push(`sonar-project.properties -> ${part}`)
    }
  }
  for (const [appBase, configFile] of [
    ["apps/web", "vitest.config.ts"],
    ["apps/mobile", "vitest.config.ts"],
    ["apps/web", "eslint.config.mjs"],
    ["apps/mobile", "eslint.config.js"],
  ]) {
    const text = readText(`${appBase}/${configFile}`)
    for (const [, rel] of text.matchAll(/['"]((?:app|components|hooks|lib|stores|__tests__)\/[^'"*]+\.(?:ts|tsx|js|mjs))['"]/g)) {
      if (!existsSync(join(ROOT, appBase, rel))) missing.push(`${appBase}/${configFile} -> ${rel}`)
    }
  }
  for (const ruleFile of ["eslint-rules/action-rows.cjs", "eslint-rules/no-text-icon-action.cjs", "tools/check-gradients.mjs"]) {
    const text = readText(ruleFile)
    for (const [, candidate] of text.matchAll(/['"]\/?((?:apps|packages)\/[^'"]+\.(?:ts|tsx|js|mjs|css))['"]/g)) {
      if (!existsSync(join(ROOT, candidate))) missing.push(`${ruleFile} -> ${candidate}`)
    }
    for (const [, rel] of text.matchAll(/['"]((?:app|components)\/[^'"]+\.(?:ts|tsx))['"]/g)) {
      if (!existsSync(join(ROOT, "apps/web", rel)) && !existsSync(join(ROOT, "apps/mobile", rel))) {
        missing.push(`${ruleFile} -> ${rel}`)
      }
    }
  }
  assert.deepEqual(missing, [])
})

test("every tracked fixture file and Maestro helper file has at least one reader", () => {
  const files = trackedFiles()
  const textFiles = files.filter((file) => file !== SELF && !/\.(png|jpg|jpeg|webp|ico|ttf|woff2?|mp4|bin|lock)$/.test(file) && file !== "package-lock.json")
  const contents = new Map()
  for (const file of textFiles) {
    const text = readText(file)
    if (!text.includes("\0")) contents.set(file, text)
  }

  const unread = []
  const fixtures = files.filter((file) => /(^|\/)(__fixtures__|fixtures|type-fixtures)\/|\.fixture\./.test(file) && !file.endsWith("/README.md"))
  for (const fixture of fixtures) {
    const name = basename(fixture)
    const stem = name.replace(/\.[^.]+$/, "")
    let found = false
    for (const [other, text] of contents) {
      if (other !== fixture && (text.includes(name) || text.includes(stem))) {
        found = true
        break
      }
    }
    if (!found) unread.push(fixture)
  }

  const maestroHelpers = files.filter((file) => file.startsWith(".maestro/") && !/^\.maestro\/flows\/[^/]+\.yaml$/.test(file))
  for (const helper of maestroHelpers) {
    const name = basename(helper)
    let found = false
    for (const [other, text] of contents) {
      if (other !== helper && text.includes(name)) {
        found = true
        break
      }
    }
    if (!found) unread.push(helper)
  }

  assert.deepEqual(unread, [])
})

test("web upgrade navigation has one owner and no hand-built /upgrade?from= URLs in app source", () => {
  const files = trackedFiles().filter(
    (file) => /^apps\/web\/(app|components|hooks|lib)\/.*\.(ts|tsx)$/.test(file) && !file.endsWith("/upgrade-route.ts"),
  )
  const handBuilt = files.filter((file) => readText(file).includes("/upgrade?from="))
  assert.deepEqual(handBuilt, [])
})

test("retired flag branches and unread translation keys are gone", () => {
  const onboarding = readText("packages/shared/src/utils/onboarding.ts")
  assert.doesNotMatch(onboarding, /guided\s*=\s*false/)
  assert.doesNotMatch(onboarding, /legacy flow/)

  const formHelpers = readText("packages/shared/src/utils/habit-form-helpers.ts")
  assert.doesNotMatch(formHelpers, /readsBareInterval/)

  const phraseParser = readText("packages/shared/src/utils/habit-phrase-parser.ts")
  assert.doesNotMatch(phraseParser, /habitPhraseFormRepeats/)

  const en = JSON.parse(readText("packages/shared/src/i18n/en.json"))
  const pt = JSON.parse(readText("packages/shared/src/i18n/pt-BR.json"))
  const readKey = (catalog, key) => key.split(".").reduce((node, part) => node?.[part], catalog)
  const retiredKeys = [
    "summary.freePrompt",
    "habits.detail.orbit.loadError",
    "calendar.orbit.loadError",
    "notifications.deleteAllConfirmTitle",
    "aiDisclosure.isAiLabel",
    "habits.closeSearch",
    "calendar.timeGrid.empty",
    "chat.habitSuggestions.edit",
    "chat.templates.back",
    "wrapped.periodQuestion",
    "wrapped.player.eyebrow.week",
    "wrapped.player.eyebrow.month",
    "wrapped.player.eyebrow.year",
    "celebration.streak.eyebrow",
    "celebration.goal.eyebrow",
    "celebration.level.eyebrow",
    "celebration.day.eyebrow",
  ]
  for (const key of retiredKeys) {
    assert.equal(readKey(en, key), undefined, `en.json still holds ${key}`)
    assert.equal(readKey(pt, key), undefined, `pt-BR.json still holds ${key}`)
  }
})

test("no dropped names, personal paths, Linear ORB ids or unpinned old-owner links remain", () => {
  // The dropped names of tools and vendors live in tools/retired-names.json, which tools/hygiene.mjs also reads.
  const retired = JSON.parse(readText("tools/retired-names.json")).names.map(({ pattern, flags = "" }) => new RegExp(pattern, flags))
  const banned = new RegExp(
    [
      "owner's `?Orbit_Pixel_9_API_35",
      "\\bthomas-brain\\b",
      "since 2026-12-22",
      "\\bread 2026-12-23\\b",
    ].join("|"),
  )
  const allowedOldOwner = new Set([
    ".github/scripts/release-admission.test.mjs",
    "apps/desktop/README.md",
    "apps/desktop/__fixtures__/channel-staging.json",
    "apps/desktop/__fixtures__/latest-production.json",
    "apps/desktop/__fixtures__/latest-staging.json",
    "apps/desktop/__tests__/config.test.ts",
    "apps/desktop/__tests__/release-plan.test.ts",
    "apps/desktop/__tests__/release-workflow.test.ts",
    "apps/desktop/__tests__/release.test.ts",
    "apps/desktop/scripts/release.ts",
    "apps/desktop/src-tauri/src/update_manifest.rs",
    "apps/desktop/src-tauri/tauri.conf.json",
    "apps/desktop/src-tauri/tauri.production.conf.json",
    "tools/desktop-bench/acceptance-runner.mjs",
    "tools/desktop-bench/test-acceptance.ts",
  ])
  const oldOwner = new RegExp("thomas" + "luizon")

  const hits = []
  for (const file of trackedFiles()) {
    if (file === SELF || file === "tools/retired-names.json" || file === "package-lock.json" || file.endsWith(".lock") || /\.(png|jpg|jpeg|webp|ico|ttf|woff2?|mp4|bin)$/.test(file)) {
      continue
    }
    const text = readText(file)
    if (text.includes("\0")) continue
    const lines = text.split(/\r?\n/)
    lines.forEach((line, index) => {
      if (banned.test(line) || retired.some((name) => name.test(line))) hits.push(`${file}:${index + 1}: ${line.trim()}`)
      if (!allowedOldOwner.has(file) && oldOwner.test(line)) hits.push(`${file}:${index + 1} (old owner): ${line.trim()}`)
    })
  }
  assert.deepEqual(hits, [])
})

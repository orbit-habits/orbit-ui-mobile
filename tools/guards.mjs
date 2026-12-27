#!/usr/bin/env node
/** Runs every product rule on the whole repository at the same time, and prints each one that fails. */
import { spawn } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const none = (pattern, ...paths) => ["sh", ["-c", `! git grep -nE '${pattern}' -- ${paths.map((path) => `'${path}'`).join(" ")}`]]
const GUARDS = {
  "the mobile app uses StyleSheet, not class names": none("className=", "apps/mobile"),
  "the mobile app uses only the fonts of DESIGN.md": none("[Rr]ubik", "apps/mobile"),
  "the apps use the color and size tokens": none("--slate-|transition-all|\\bh-screen\\b", "apps/web/*.tsx", "apps/web/*.css", "apps/mobile/*.tsx", ":!*/__tests__/*", ":!*.test.tsx", ":!*/globals.css"),
  "the apps have no decorative gradient": ["node", ["tools/check-gradients.mjs"]],
  "no style looks up from the pointer to its parents": none(":has\\([^{]*:(hover|active)[^{]*\\)[^{]*\\{|has-\\[[^]]*:(hover|active)", "apps/web/*.css", "apps/web/*.tsx"),
  "the padding follows the scale": ["node", ["eslint-rules/_spacing-contract.cjs"]],
  "the text follows BRAND.md": ["node", ["tools/check-copy.mjs", "--check"]],
  "the text has no new long dash": ["node", ["tools/check-dashes.mjs", "--check-baseline"]],
  "no error is dropped with no comment that says why": ["node", ["tools/check-empty-catch.mjs"]],
  "each translation key exists": ["node", ["tools/check-i18n-usage.mjs"]],
  // The brackets keep this line out of its own search. The kept files are the pinned API documents, the module that reads the values the API still sends
  // under the previous name until its contract stage, the lock file of the Rust crates and an outside model id.
  "the AI has one name, Orbit": none("(^|[^A-Za-z])astr[a]|Astr[a]|ASTR[A]", ".", ":!packages/shared/src/types/__generated__/*", ":!packages/shared/scripts/__fixtures__/*", ":!packages/shared/src/chat/server-value-aliases.ts", ":!apps/desktop/src-tauri/Cargo.lock", ":!factory/config.json"),
  "each native module has one copy": ["node", ["tools/check-native-module-copies.mjs"]],
  "nothing is unused, no new block is copied and no retired name is back": ["node", ["tools/hygiene.mjs", "--base", "origin/main"]],
  "the packages are the set of the Expo SDK": ["sh", ["-c", "cd apps/mobile && EXPO_OFFLINE=1 ../../node_modules/.bin/expo install --check"]],
  "the API types match the pinned API": ["sh", ["-c", "cd packages/shared && node scripts/generate-contract.mjs --check"]],
  "no workspace hides an override": ["sh", ["-c", "jq -e -s 'all(.[]; has(\"overrides\") | not)' apps/*/package.json packages/*/package.json"]],
}

const results = await Promise.all(
  Object.entries(GUARDS).map(
    ([name, [program, args]]) =>
      new Promise((done) => {
        const child = spawn(program, args, { cwd: root, env: { ...process.env, CI: "1" } })
        let output = ""
        for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk))
        child.on("close", (code) => done({ name, ok: code === 0, output }))
      }),
  ),
)
for (const { name, ok, output } of results) console.log(ok ? `ok   ${name}` : `FAIL ${name}\n${output.slice(-3000)}`)
process.exit(results.every(({ ok }) => ok) ? 0 : 1)

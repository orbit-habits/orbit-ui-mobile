import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

/**
 * The night of 2026-12-25 (#3117): at 22:00 the factory began the production release while a staging release still built the
 * iPhone. Staging then had 3f713a6f11 on Android and c3eb90b050 on the iPhone, and production stopped with "staging has two
 * commits of the app". These are the answers that GitHub and Render gave then, read with `gh api` and `curl`.
 */
const STAGING_ANDROID = "3f713a6f112f431d6b4d0374c8c8f0f347ceb3d2"
const BOTH = "c3eb90b050334fa95beaf714e06a02425a7656fe"
const IOS_PRODUCTION = "fa2376a34775bbab58f2c4168c8e7215be76c14e"
const UI = "orbit-habits/orbit-ui-mobile"
const RECORDS = {
  "android-release": [
      {"sha":"3f713a6f112f431d6b4d0374c8c8f0f347ceb3d2","environment":"staging","payload":{"app_version":"1.3.229","android_version_code":"343","track":"internal","api_base":"https://api-staging.useorbit.org"}},
      {"sha":"c3eb90b050334fa95beaf714e06a02425a7656fe","environment":"production","payload":{"app_version":"1.3.228","android_version_code":"342","track":"production","api_base":"https://api.useorbit.org"}},
      {"sha":"c3eb90b050334fa95beaf714e06a02425a7656fe","environment":"staging","payload":{"app_version":"1.3.227","android_version_code":"341","track":"internal","api_base":"https://api-staging.useorbit.org"}},
      {"sha":"d8366a46694f29bb459634e542c3b492ddce6da4","environment":"staging","payload":{"app_version":"1.3.226","android_version_code":"340","track":"internal","api_base":"https://api-staging.useorbit.org"}},
      {"sha":"d9930eddb33e28ec838173fe404a7e2d3dc18834","environment":"staging","payload":{"app_version":"1.3.225","android_version_code":"339","track":"internal","api_base":"https://api-staging.useorbit.org"}},
      {"sha":"fa2376a34775bbab58f2c4168c8e7215be76c14e","environment":"production","payload":{"app_version":"1.3.224","android_version_code":"338","track":"production","api_base":"https://api.useorbit.org"}},
    ],
  "ios-release": [
      {"sha":"c3eb90b050334fa95beaf714e06a02425a7656fe","environment":"staging","payload":{"app_version":"1.3.227","ios_build_number":"69","variant":"staging"}},
      {"sha":"d8366a46694f29bb459634e542c3b492ddce6da4","environment":"staging","payload":{"app_version":"1.3.226","ios_build_number":"68","variant":"staging"}},
      {"sha":"d9930eddb33e28ec838173fe404a7e2d3dc18834","environment":"staging","payload":{"app_version":"1.3.225","ios_build_number":"67","variant":"staging"}},
      {"sha":"fa2376a34775bbab58f2c4168c8e7215be76c14e","environment":"production","payload":{"app_version":"1.3.224","ios_build_number":"66","variant":"production"}},
      {"sha":"fa2376a34775bbab58f2c4168c8e7215be76c14e","environment":"staging","payload":{"app_version":"1.3.223","ios_build_number":"65","variant":"staging"}},
      {"sha":"9b840d42d1077f336c09063efc03263f40a6244b","environment":"staging","payload":{"app_version":"1.3.222","ios_build_number":"64","variant":"staging"}},
    ],
}
const DEPLOYMENTS = {
    "orbit-habits/orbit-ui-mobile": [
      {"environment":"staging","at":"2026-12-26T00:50:53Z"},
      {"environment":"ios-staging","at":"2026-12-26T00:32:37Z"},
      {"environment":"production","at":"2026-12-26T00:30:46Z"},
      {"environment":"ios-production","at":"2026-12-26T00:09:17Z"},
      {"environment":"staging","at":"2026-12-25T23:57:35Z"},
      {"environment":"ios-staging","at":"2026-12-25T23:57:24Z"},
      {"environment":"production","at":"2026-12-25T23:52:13Z"},
      {"environment":"desktop-production","at":"2026-12-25T23:47:30Z"},
    ],
    "orbit-habits/orbit-api": [
      {"environment":"production","at":"2026-12-25T23:28:02Z"},
      {"environment":"production","at":"2026-12-25T23:21:24Z"},
      {"environment":"render-operations","at":"2026-12-25T17:08:22Z"},
      {"environment":"render-operations","at":"2026-12-25T17:08:06Z"},
      {"environment":"render-operations","at":"2026-12-25T16:42:44Z"},
      {"environment":"production","at":"2026-12-25T04:57:00Z"},
      {"environment":"production","at":"2026-12-25T04:50:24Z"},
      {"environment":"render-operations","at":"2026-12-25T01:21:46Z"},
    ],
    "orbit-habits/orbit-landing-page": [
      {"environment":"production","at":"2026-12-26T00:08:02Z"},
      {"environment":"production","at":"2026-12-26T00:06:51Z"},
      {"environment":"staging","at":"2026-12-25T12:39:06Z"},
      {"environment":"staging","at":"2026-12-25T12:37:59Z"},
      {"environment":"production","at":"2026-12-25T05:36:21Z"},
      {"environment":"production","at":"2026-12-25T05:35:24Z"},
      {"environment":"staging","at":"2026-12-25T05:34:02Z"},
      {"environment":"staging","at":"2026-12-25T05:33:08Z"},
    ],
}
const GITHUB = {
  ...Object.fromEntries(Object.entries(RECORDS).map(([task, records]) => [`repos/${UI}/deployments?task=${task}&per_page=100`, records])),
  ...Object.fromEntries(Object.entries(DEPLOYMENTS).map(([repository, list]) => [`repos/${repository}/deployments?per_page=100`, list])),
  [`repos/${UI}/compare/${IOS_PRODUCTION}...${BOTH}`]: {"ahead":70,"files":["apps/mobile/app/(tabs)/calendar.tsx","apps/mobile/app/(tabs)/calendar/_components/calendar-agenda-view.tsx","apps/mobile/app/(tabs)/calendar/_components/calendar-day-detail.tsx","apps/mobile/app/(tabs)/calendar/_components/calendar-stats.tsx","apps/mobile/app/(tabs)/calendar/_components/calendar-view-router.tsx"]},
}
const SUSPENDED = "suspended"
const SERVED = {
  "https://api.useorbit.org/health": "9b816181e1fba8ec8f7eac93d9cd0c4124fa4abf",
  "https://api-staging.useorbit.org/health": SUSPENDED,
  "https://orbit-web-3qmv.onrender.com/api/health": BOTH,
  "https://orbit-web-staging-eakn.onrender.com/api/health": SUSPENDED,
  "https://useorbit.org": "f47f2a3947e12fb30ee8bf31b60d70aa3b17d887",
  "https://orbit-landing-staging.onrender.com": "f47f2a3947e12fb30ee8bf31b60d70aa3b17d887",
}

/** Runs `node factory/release.mjs production --dry-run` with a `gh` and a network that give the recorded answers. */
function releaseProduction(at) {
  const folder = mkdtempSync(join(tmpdir(), "release-3117-"))
  writeFileSync(join(folder, "github.json"), JSON.stringify(GITHUB))
  writeFileSync(join(folder, "gh"), `#!/usr/bin/env node
const [command, path] = process.argv.slice(2)
const answers = JSON.parse(require("node:fs").readFileSync(${JSON.stringify(join(folder, "github.json"))}, "utf8"))
if (command !== "api" || !(path in answers)) {
  console.error("no recorded answer for gh " + process.argv.slice(2).join(" "))
  process.exit(1)
}
console.log(JSON.stringify(answers[path]))
`)
  chmodSync(join(folder, "gh"), 0o755)
  writeFileSync(join(folder, "network.mjs"), `const served = ${JSON.stringify(SERVED)}
globalThis.fetch = async (url) => {
  if (!(url in served)) throw new Error("no recorded answer for " + url)
  if (served[url] === ${JSON.stringify(SUSPENDED)}) return new Response("This service has been suspended.", { status: 503, headers: { "x-render-routing": "suspend" } })
  return new Response(JSON.stringify({ status: "ok", commit: served[url] }))
}
`)
  const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
  const run = spawnSync(process.execPath, ["--import", join(folder, "network.mjs"), "factory/release.mjs", "production", "--dry-run", "--at", at], {
    cwd: ui,
    encoding: "utf8",
    env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, ORBIT_FACTORY_ROOT: folder },
  })
  rmSync(folder, { recursive: true, force: true })
  return { code: run.status, output: `${run.stdout}${run.stderr}` }
}

test("a staging release that still builds the iPhone stops no production release, and the phones take the commit that both had", () => {
  const { code, output } = releaseProduction("2026-12-26T01:05:00Z")
  assert.equal(code, 0, output)
  assert.match(output, /may start: no release yet in this night/)
  assert.match(output, new RegExp(`staging has ${STAGING_ANDROID.slice(0, 10)} on Android and ${BOTH.slice(0, 10)} on the iPhone, so the phones take ${BOTH.slice(0, 10)}`))
  // Android already has that commit on production, and the iPhone gets its version.
  assert.doesNotMatch(output, /Android 1\.3\.\d+/)
  assert.match(output, new RegExp(`iPhone 1\\.3\\.228 \\(70\\) at ${BOTH.slice(0, 10)}`))
  assert.doesNotMatch(output, /Release staging first/)
})

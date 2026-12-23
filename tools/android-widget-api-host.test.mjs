import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

// The Android widget of a build fetches from the API that the build signs in on (orbit-tickets#2714).
// Expo prebuild writes the host into the app manifest, and the widget reads it there.
const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const mobile = join(repository, "apps", "mobile")
const KEY = "org.useorbit.app.widget.API_BASE"

/** The Android manifest that `expo prebuild` writes for one app variant, from the real Expo CLI and the real config plugins. */
function prebuiltManifest(variant) {
  const output = execFileSync(join(repository, "node_modules", ".bin", "expo"), ["config", "--type", "introspect", "--json"], {
    cwd: mobile,
    encoding: "utf8",
    env: { ...process.env, ORBIT_APP_VARIANT: variant, CI: "1", EXPO_NO_TELEMETRY: "1" },
    maxBuffer: 1 << 26,
  })
  const config = JSON.parse(output)
  return { package: config.android.package, manifest: config._internal.modResults.android.manifest.manifest }
}

const widgetHosts = (manifest) => (manifest.application[0]["meta-data"] ?? []).filter(({ $ }) => $["android:name"] === KEY).map(({ $ }) => $["android:value"])

for (const [variant, packageName, host] of [
  ["staging", "org.useorbit.app.staging", "https://api-staging.useorbit.org"],
  ["production", "org.useorbit.app", "https://api.useorbit.org"],
]) {
  test(`a ${variant} build gives its Android widget the ${variant} API host`, () => {
    const built = prebuiltManifest(variant)
    assert.equal(built.package, packageName)
    assert.deepEqual(widgetHosts(built.manifest), [host])
  })
}

test("the Android widget fetches from the host of the manifest and holds no host of its own", () => {
  const service = readFileSync(join(mobile, "modules/orbit-widget/android/src/main/java/org/useorbit/app/widget/OrbitWidgetService.kt"), "utf8")
  assert.doesNotMatch(service, /https?:\/\/[a-z0-9.-]+/i)
  assert.match(service, new RegExp(`"${KEY.replaceAll(".", "\\.")}"`))
  assert.match(service, /getApplicationInfo\(context\.packageName, PackageManager\.GET_META_DATA\)/)
})

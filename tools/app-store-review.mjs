#!/usr/bin/env node
import { pathToFileURL } from "node:url"
import { apiClient, appStoreToken } from "./lib/app-store-connect.mjs"

const USAGE = `usage: app-store-review.mjs gate --app-id <apple id> --version <x.y.z>
       app-store-review.mjs submit --app-id <apple id> --version <x.y.z> --build <number>
gate fails while another version of the iPhone app waits for App Store review, so a second version never goes to the App Store.
submit puts the version with its processed build into review, with automatic release: the version reaches people when Apple approves it.
Reads APP_STORE_CONNECT_API_KEY_ID, APP_STORE_CONNECT_API_ISSUER_ID and APP_STORE_CONNECT_API_PRIVATE_KEY from the environment.
exit codes: 0 done; 1 a version waits for review or the API failed; 2 invalid arguments`

/** The states of a version that Apple has not yet answered. */
export const IN_REVIEW = new Set(["WAITING_FOR_REVIEW", "IN_REVIEW"])

const versionsOf = (client, appId) => client.getAll(`/v1/apps/${appId}/appStoreVersions`, { "filter[platform]": "IOS", limit: "200" })
const stateOf = ({ attributes }) => attributes?.appStoreState

/** The versions of the app, other than `version`, that wait for review. */
export const waitingFor = async ({ client, appId, version }) =>
  (await versionsOf(client, appId)).filter((entry) => IN_REVIEW.has(stateOf(entry)) && entry.attributes.versionString !== version)

export async function gate({ client, appId, version }) {
  const waiting = await waitingFor({ client, appId, version })
  if (waiting.length > 0) {
    throw new Error(`Version ${waiting.map((entry) => entry.attributes.versionString).join(", ")} waits for App Store review, so ${version} does not go to the App Store. Release again after Apple answers`)
  }
}

/** Gives the version its build and the automatic release, and sends it to review. A version that already waits stays as it is. */
export async function submit({ client, appId, version, buildNumber }) {
  await gate({ client, appId, version })
  const versions = await versionsOf(client, appId)
  let target = versions.find((entry) => entry.attributes.versionString === version)
  if (target && IN_REVIEW.has(stateOf(target))) return { id: target.id, submitted: false }
  if (!target) {
    target = (await client.post("/v1/appStoreVersions", { data: {
      type: "appStoreVersions", attributes: { platform: "IOS", versionString: version, releaseType: "AFTER_APPROVAL" },
      relationships: { app: { data: { type: "apps", id: appId } } },
    } })).data
  } else {
    await client.patch(`/v1/appStoreVersions/${target.id}`, { data: { type: "appStoreVersions", id: target.id, attributes: { releaseType: "AFTER_APPROVAL" } } })
  }
  const [build] = await client.getAll("/v1/builds", {
    "filter[app]": appId, "filter[preReleaseVersion.version]": version, "filter[version]": buildNumber,
    "filter[preReleaseVersion.platform]": "IOS", limit: "1",
  })
  if (build?.attributes?.processingState !== "VALID") throw new Error(`Build ${version} (${buildNumber}) is not VALID, so it cannot go to review`)
  await client.patch(`/v1/appStoreVersions/${target.id}/relationships/build`, { data: { type: "builds", id: build.id } })
  const { data: submission } = await client.post("/v1/reviewSubmissions", { data: {
    type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: appId } } },
  } })
  await client.post("/v1/reviewSubmissionItems", { data: {
    type: "reviewSubmissionItems",
    relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: target.id } } },
  } })
  await client.patch(`/v1/reviewSubmissions/${submission.id}`, { data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } } })
  return { id: target.id, submitted: true }
}

export const parseArguments = (args) => {
  const [command, ...rest] = args
  const values = {}
  for (let index = 0; index < rest.length; index += 2) {
    if (!["--app-id", "--version", "--build"].includes(rest[index]) || rest[index + 1] === undefined) return null
    values[rest[index].slice(2)] = rest[index + 1]
  }
  if (!["gate", "submit"].includes(command) || !/^\d+$/.test(values["app-id"] ?? "") || !/^\d+(\.\d+){1,2}$/.test(values.version ?? "")) return null
  if (command === "submit" && !/^[1-9]\d*$/.test(values.build ?? "")) return null
  return { command, appId: values["app-id"], version: values.version, buildNumber: values.build }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) { console.log(USAGE); process.exit(0) }
  const options = parseArguments(args)
  if (!options) { console.error(USAGE); process.exit(2) }
  try {
    const credentials = {
      keyId: process.env.APP_STORE_CONNECT_API_KEY_ID, issuerId: process.env.APP_STORE_CONNECT_API_ISSUER_ID,
      privateKey: process.env.APP_STORE_CONNECT_API_PRIVATE_KEY,
    }
    appStoreToken(credentials)
    const client = apiClient(() => appStoreToken(credentials))
    if (options.command === "gate") await gate({ client, ...options })
    else {
      const { submitted } = await submit({ client, ...options })
      console.log(submitted ? `Version ${options.version} is in App Store review with automatic release` : `Version ${options.version} already waits for review`)
    }
  } catch (error) { console.error(error.message); process.exit(1) }
}

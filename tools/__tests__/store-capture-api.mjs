import { T, same } from "./_harness.mjs"
import { apiEnv, bridge, createSql, dropSql, flagsSql, parseArgs, retrospectiveBody } from "../store-capture-api.mjs"

const recap = { period: "week", metrics: { completed: 12 }, dateFrom: "2026-11-01", dateTo: "2026-11-07", insights: ["dropped"] }
const reply = (text) => ({ ok: true, status: 200, text: async () => text, headers: { get: () => "text/plain" }, arrayBuffer: async () => new TextEncoder().encode(text).buffer })

export const cases = async () => {
  const parsed = parseArgs(["--port", "6000", "--ref", "abc", "--", "node", "seed.mjs"])
  same("parseArgs reads the options and the command after --", [parsed.options.port, parsed.options.upstreamPort, parsed.options.ref, parsed.command], [6000, 5057, "abc", ["node", "seed.mjs"]])
  same("parseArgs refuses an unknown option, a missing value, no command, a bad port and equal ports", [["--x", "--", "a"], ["--ref"], ["--port", "1"], ["--port", "70000", "--", "a"], ["--upstream-port", "5055", "--", "a"]].map((argv) => parseArgs(argv).error), ["unknown option --x", "--ref needs a value", "a command after -- is required", "--port must be a port, got 70000", "--port and --upstream-port must differ"])
  same("the drop names only the isolated database and role", dropSql, "DROP DATABASE IF EXISTS orbit_store_capture WITH (FORCE); DROP ROLE IF EXISTS orbit_store_role;")
  same("the create resets then creates the isolated database with the password", createSql("pw"), { reset: `${dropSql} CREATE ROLE orbit_store_role WITH LOGIN SUPERUSER PASSWORD 'pw';`, create: "CREATE DATABASE orbit_store_capture OWNER orbit_store_role;" })
  T("the flags SQL clears the minimum version and turns on the four capture flags", ["'0.0.0'", "'astra_conversation_recording', 'astra_block_first', 'orbit_guided_flows', 'gamification_free_tier'"].every((part) => flagsSql.includes(part)))
  const env = apiEnv({ upstreamPort: 5057, password: "pw", encryptionKey: "key", jwtKey: "jwt", fake: (size) => `f${size}` })
  same("apiEnv points the API at the isolated database with bot protection off", [env.ASPNETCORE_ENVIRONMENT, env.ConnectionStrings__DefaultConnection, env.Encryption__Key, env.Jwt__SecretKey, env.BotProtection__Enabled, env.Storage__S3__PublicBaseUrl, env.Ses__SecretAccessKey], ["Development", "Host=127.0.0.1;Port=5432;Database=orbit_store_capture;Username=orbit_store_role;Password=pw", "key", "jwt", "false", "http://127.0.0.1:5057/local-s3", "f16"])
  const body = retrospectiveBody(recap, "pt-BR")
  same("retrospectiveBody keeps the period, metrics and dates of the recap", [body.period, body.metrics, body.dateFrom, body.dateTo, body.fromCache, body.insights], ["week", { completed: 12 }, "2026-11-01", "2026-11-07", false, undefined])
  T("retrospectiveBody writes the narrative in the language", body.narrative.highlights.startsWith("Começo") && retrospectiveBody(recap, "en").narrative.highlights.startsWith("Morning"))
  T("retrospectiveBody leaves out the dates of a recap with none", !("dateFrom" in retrospectiveBody({ period: "week", metrics: {} }, "en")))
  const calls = []
  const handle = bridge("http://api", async (url, init) => (calls.push({ url, ...init }), reply(url.includes("/recap") ? JSON.stringify(recap) : "ok")))
  const retro = await handle({ method: "GET", url: "/api/habits/retrospective?period=week&language=pt-BR", authorization: "Bearer t", body: Buffer.alloc(0) })
  same("bridge answers the retrospective from the recap of the same period", [calls[0].url, calls[0].headers, retro.status, JSON.parse(retro.body)], ["http://api/api/gamification/recap?period=week", { "x-app-version": "9.9.9", Authorization: "Bearer t" }, 200, body])
  const post = await handle({ method: "POST", url: "/api/habits?x=1", body: Buffer.from("{}") })
  same("bridge forwards every other call with the app version and the body", [calls[1].url, calls[1].method, calls[1].headers, String(calls[1].body), post.status, post.type, String(post.body)], ["http://api/api/habits?x=1", "POST", { "x-app-version": "9.9.9", "Content-Type": "application/json" }, "{}", 200, "text/plain", "ok"])
  await handle({ method: "GET", url: "/api/habits", body: Buffer.from("{}") })
  same("bridge sends no body on a GET", calls[2].body, undefined)
}

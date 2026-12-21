import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { gzipSync } from "node:zlib"
import { serve, transactionsOf } from "./fake-sentry.mjs"

const item = (type, payload, sized) => `${JSON.stringify({ type, ...(sized ? { length: Buffer.byteLength(payload) } : {}) })}\n${payload}\n`
const envelope = (sized) => Buffer.from(`{"dsn":"http://local@localhost/1"}\n${item("event", '{"message":"olá"}', sized)}${item("transaction", '{"transaction":"ui.tap.response"}', sized)}`)

test("a transaction is read next to another item, with and without a length", () => {
  for (const sized of [true, false]) assert.deepEqual(transactionsOf(envelope(sized)), [{ transaction: "ui.tap.response" }])
  assert.deepEqual(transactionsOf(Buffer.from("{}\n")), [])
})

test("the local Sentry keeps plain and gzip envelopes, and refuses a broken one", async () => {
  const server = serve(0)
  await once(server, "listening")
  const base = `http://localhost:${server.address().port}`
  const post = async (body, headers = {}) => (await fetch(`${base}/api/1/envelope/?sentry_key=local`, { method: "POST", body, headers })).status
  try {
    assert.equal(await post(envelope(true)), 200)
    assert.equal(await post(gzipSync(envelope(true)), { "content-encoding": "gzip" }), 200)
    assert.equal(await post("{}\nnot json\n"), 400)
    assert.equal((await (await fetch(`${base}/transactions`)).json()).length, 2)
    assert.deepEqual(await (await fetch(`${base}/transactions?since=${Date.now() + 60_000}`)).json(), [])
  } finally {
    server.close()
  }
})

import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readCommand } from "./release.mjs"

test("a transient transport failure on a read is retried, and a permanent error stops", () => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-release-read-"))
  const count = join(dir, "count")
  const script = join(dir, "read.cjs")
  writeFileSync(script, `const fs = require('node:fs'); const file = process.argv[2]; if (!fs.existsSync(file)) { fs.writeFileSync(file, '1'); console.error('unexpected EOF'); process.exit(1) } console.log('ok')`)
  assert.equal(readCommand(process.execPath, [script, count]), "ok")
  assert.equal(readFileSync(count, "utf8"), "1")
  assert.throws(() => readCommand(process.execPath, ["-e", "console.error('authentication required'); process.exit(1)"]), /authentication required/)
})

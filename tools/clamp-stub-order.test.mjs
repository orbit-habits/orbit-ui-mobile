import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "web")

// Ticket 3116: measureClampedPersonalText replaced the global ResizeObserver, but the page's shared observer kept the
// one that an earlier test of the file built, so the clamp stub only reported when its test ran alone.
const suite = `import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { PersonalText } from '@/components/ui/personal-text'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'

const title = 'Read a chapter before bed '.repeat(4)

it('measures a text before the clamp stub, so the page observer exists', () => {
  render(<PersonalText onClampedChange={() => {}}>{title}</PersonalText>)
})

it('reports a clamped text at once through the clamp stub, also after an earlier test built the page observer', () => {
  const restore = measureClampedPersonalText()
  try {
    const onClampedChange = vi.fn()
    render(<PersonalText onClampedChange={onClampedChange}>{title}</PersonalText>)
    expect(onClampedChange).toHaveBeenLastCalledWith(true)
  } finally { restore() }
})

it('gets no report from the clamp stub after its restore', () => {
  const onClampedChange = vi.fn()
  render(<PersonalText onClampedChange={onClampedChange}>{title}</PersonalText>)
  expect(onClampedChange).not.toHaveBeenCalled()
})
`

test("the clamp stub of a person's text reports at once whatever test of the file ran before it", { timeout: 5 * 60 * 1000 }, () => {
  const file = join(web, "__tests__", "support", `clamp-stub-order-${process.pid}.test.tsx`)
  writeFileSync(file, suite)
  try {
    const run = spawnSync("npx", ["vitest", "run", "--project=jsdom", file], {
      cwd: web,
      encoding: "utf8",
      env: { ...process.env, CI: "", VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" },
    })
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`.slice(-4000))
  } finally {
    rmSync(file, { force: true })
  }
})

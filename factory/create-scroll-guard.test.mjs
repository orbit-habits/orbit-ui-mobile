import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseAllDocuments } from 'yaml'

const flow = parseAllDocuments(readFileSync(new URL('../.maestro/flows/create-screen-keeps-bars.yaml', import.meta.url), 'utf8'))[1].toJSON()
const commands = flow.find((step) => step.runFlow?.when?.platform === 'Android').runFlow.commands

function accepts(before, after) {
  const output = {}
  let visible = before
  function run(steps) {
    for (const step of steps) {
      if (step.tapOn?.id === 'fab') visible = after
      if (step.assertNotVisible && visible.has(step.assertNotVisible)) return false
      if (step.evalScript?.includes('habit3WasHidden = false')) output.hidden = false
      if (step.evalScript?.includes('habit3WasHidden = true')) output.hidden = true
      if (step.runFlow) {
        const when = step.runFlow.when
        const matches = when.notVisible ? !visible.has(when.notVisible) : when.true ? output.hidden : true
        if (matches && !run(step.runFlow.commands)) return false
      }
    }
    return true
  }
  return run(commands)
}

test('the flow rejects a jump from Habit 4 to Habit 3', () => {
  const before = new Set(['Habit 4', 'Habit 5', 'Habit 6', 'Habit 7', 'Habit 8', 'Habit 9'])
  assert.equal(accepts(before, before), true)
  assert.equal(accepts(before, new Set([...before, 'Habit 3'])), false)
})

test('the page that scrolls All saves and restores its position', () => {
  const page = readFileSync(new URL('../apps/mobile/components/kit/page-scroll.tsx', import.meta.url), 'utf8')
  assert.match(page, /useKeptListOffset\(restore\)/)
  assert.match(page, /kept\.onScroll\(offset\.current\)/)
  assert.match(page, /kept\.onLayout\(event\)/)
})

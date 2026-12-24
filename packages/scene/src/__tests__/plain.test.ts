import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { HABIT_FILES } from '../index.js'
import { writePlain } from '../../scripts/write-plain.js'
import { shapesOf } from '../habits.js'

const file = (name: string) => readFileSync(new URL(`../things/${name}.bin`, import.meta.url))

it.each(HABIT_FILES)('the ready file of %s for the phone has the same shape as the small file of the page', async (name) => {
  const small = await shapesOf(gunzipSync(file(name)))
  const plain = file(`plain/${name}`)
  expect(plain.equals(writePlain(small)), 'run npm run plain -w @orbit/scene').toBe(true)
  expect(await shapesOf(new Uint8Array(plain))).toEqual(small)
})

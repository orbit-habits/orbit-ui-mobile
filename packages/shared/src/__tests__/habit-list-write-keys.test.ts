import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const KEY = 'mutationKey: habitListMutationKey'
const root = join(__dirname, '../../../../apps')
const keyedWrites = (client: string) => Object.fromEntries(
  readdirSync(join(root, client, 'hooks')).filter((name) => name.endsWith('.ts'))
    .map((name): [string, number] => [name, readFileSync(join(root, client, 'hooks', name), 'utf8').split(KEY).length - 1])
    .filter(([, count]) => count > 0),
)

describe('habit list write keys', () => {
  it('keys the same writes on web and mobile', () => {
    const web = keyedWrites('web')
    expect(Object.keys(web).length).toBeGreaterThan(0)
    expect(keyedWrites('mobile')).toEqual(web)
  })
})

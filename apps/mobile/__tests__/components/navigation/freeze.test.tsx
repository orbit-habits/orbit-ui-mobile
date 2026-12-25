import { useEffect, useState, useSyncExternalStore } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Freeze } from '@/components/navigation/freeze'

const probe = vi.hoisted(() => {
  const seen = { commits: 0 }
  // WHY: React reads this hook only at load, and test-setup.ts loaded react-test-renderer first. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: () => { seen.commits += 1 } })
  for (const key of Object.keys(require.cache)) if (key.includes('react-test-renderer')) delete require.cache[key]
  return { seen, TestRenderer: require('react-test-renderer') as typeof import('react-test-renderer') }
})

const TABS = [0, 1, 2, 3]
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })
const listeners = new Set<() => void>()
const world = { value: 0, stops: 0, setTab: (_tab: number) => {}, bump: [] as (() => void)[] }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const publish = () => { world.value += 1; listeners.forEach((listener) => listener()) }

function Page({ id }: Readonly<{ id: number }>) {
  const value = useSyncExternalStore(subscribe, () => world.value)
  const [own, setOwn] = useState(0)
  useEffect(() => {
    world.bump[id] = () => setOwn((now) => now + 1)
    return () => { world.stops += 1 }
  }, [id])
  return <>{`${id}:${value}:${own}`}</>
}

function Pages() {
  const [tab, setTab] = useState(0)
  useEffect(() => { world.setTab = setTab }, [])
  return TABS.map((id) => <Freeze key={id} freeze={id !== tab}><Page id={id} /></Freeze>)
}

let tree: import('react-test-renderer').ReactTestRenderer
beforeEach(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false)
  Object.assign(world, { value: 0, stops: 0 })
  tree = probe.TestRenderer.create(<Pages />)
  await wait(50)
  for (const id of [1, 2, 3, 0]) { world.setTab(id); await wait(30) }
  probe.seen.commits = 0
})
afterEach(async () => { tree.unmount(); await wait(20) })

describe('Freeze', () => {
  it.each([
    ['the state of one frozen page', () => world.bump[2]!()],
    ['the state of each frozen page, one after the other', () => { world.bump[1]!(); setTimeout(() => world.bump[2]!(), 5); setTimeout(() => world.bump[3]!(), 10) }],
    ['a store that each page reads', publish],
  ])('takes an update of %s with no more than one commit for each update', async (_name, update) => {
    update()
    await wait(400)
    expect(probe.seen.commits).toBeLessThanOrEqual(3)
  })

  it('shows the latest data of a page when it returns, and keeps its effects', async () => {
    publish()
    world.bump[2]!()
    await wait(30)
    expect(JSON.stringify(tree.toJSON())).toContain('0:1:0')
    world.setTab(2)
    await wait(50)
    expect(JSON.stringify(tree.toJSON())).toContain('2:1:1')
    expect(world.stops).toBe(0)
  })
})

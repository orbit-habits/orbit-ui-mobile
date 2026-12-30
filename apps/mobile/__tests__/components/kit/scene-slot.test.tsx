import { useEffect } from 'react'
import type { View } from 'react-native'
import TestRenderer from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { SceneSlot, SceneStage, useSceneAnchor } from '@/components/kit/scene-slot'
import { Freeze } from '@/components/navigation/freeze'
import { useDeclareMomentPage, useHasMomentPage } from '@/stores/moment-page'
import { SceneHostContext } from '@/components/scene'
import type { SceneRun } from '@/components/scene/scene-director'

function Sky({ top }: Readonly<{ top: number }>) {
  const place = useSceneAnchor('sky')
  useEffect(() => place({ measureInWindow: (tell: (left: number, top: number, width: number, height: number) => void) => tell(0, top, 390, 90) } as unknown as View), [place, top])
  return null
}

function render(page: React.ReactNode) {
  const runs = new Map<object, SceneRun>()
  const host = { show: (owner: object, run: SceneRun) => { runs.set(owner, run) }, hide: (owner: object) => { runs.delete(owner) }, moved: vi.fn() }
  const draw = (body: React.ReactNode) => <SceneHostContext.Provider value={host}>{body}</SceneHostContext.Provider>
  let tree!: TestRenderer.ReactTestRenderer
  void TestRenderer.act(() => { tree = TestRenderer.create(draw(page)) })
  return {
    update: (next: React.ReactNode) => { void TestRenderer.act(() => { tree.update(draw(next)) }) },
    skyOf: (act: string) => [...runs.values()].find((run) => run.spec.act === act)?.measure('sky')?.top,
  }
}

const conversation = <SceneStage key="conversation"><Sky top={93} /><SceneSlot scene={{ act: 'hello' }} /></SceneStage>

it('a page behind the conversation never moves the Orbit of the conversation', () => {
  const app = render(<>{conversation}<SceneStage key="page"><Sky top={600} /><SceneSlot scene={{ act: 'perch' }} /></SceneStage></>)
  expect(app.skyOf('hello')).toBe(93)
  expect(app.skyOf('perch')).toBe(600)
  app.update(conversation)
  expect(app.skyOf('hello')).toBe(93)
})

it('a part that leaves late keeps the place of the part that came after it', () => {
  const slot = <SceneSlot key="slot" scene={{ act: 'hello' }} />
  const app = render(<SceneStage><Sky key="old" top={10} /><Sky key="new" top={20} />{slot}</SceneStage>)
  expect(app.skyOf('hello')).toBe(20)
  app.update(<SceneStage><Sky key="new" top={20} />{slot}</SceneStage>)
  expect(app.skyOf('hello')).toBe(20)
})

function CompletedToday() {
  useDeclareMomentPage(true)
  return <SceneStage><Sky top={42} /><SceneSlot scene={{ act: 'hello' }} /></SceneStage>
}

it('a frozen Today releases its orange paper and Orbit until it returns', () => {
  let orange = false
  function Bar() {
    const moment = useHasMomentPage()
    useEffect(() => { orange = moment }, [moment])
    return null
  }
  const tabs = (away: boolean) => <><Bar /><Freeze freeze={away}><CompletedToday /></Freeze></>
  const app = render(tabs(false))
  expect(orange).toBe(true)
  expect(app.skyOf('hello')).toBe(42)
  app.update(tabs(true))
  expect.soft(orange).toBe(false)
  expect.soft(app.skyOf('hello')).toBeUndefined()
  app.update(tabs(false))
  expect(orange).toBe(true)
  expect(app.skyOf('hello')).toBe(42)
  app.update(null)
  expect(app.skyOf('hello')).toBeUndefined()
})

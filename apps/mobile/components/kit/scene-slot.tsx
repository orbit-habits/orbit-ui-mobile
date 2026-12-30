import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import type { View } from 'react-native'
import type { Rect } from '@orbit/scene'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SceneHostContext, SceneLayerContext } from '@/components/scene'
import { useIsScreenInFront } from '@/components/scene/use-screen-in-front'
import { useAppTheme } from '@/lib/use-app-theme'

/** The short names that the acts of `packages/scene` use. The web app has the same ones, as `data-scene`. */
export type SceneAnchorName =
  | 'title' | 'title-line' | 'huge' | 'medal' | 'sky' | 'hub' | 'plus' | 'desk' | 'moon' | 'moon-check' | 'ruler' | 'ruler-now' | 'answer' | 'word' | 'sentence' | 'band'
  | 'ways' | 'cell' | 'row' | 'dock' | 'bar' | 'sheet' | 'day-circle' | 'day-today' | 'dial' | 'thing' | 'week-day' | 'deal' | 'lane' | 'seven' | 'usage'
  | 'goal' | 'step' | 'room' | 'day' | 'day-now' | 'wire-now' | 'snake-day' | 'nowline' | 'string' | 'string-now'

interface SceneAnchors {
  register: (name: SceneAnchorName, index: number, node: View) => () => void
  measure: (name: string, index?: number) => Rect | null
}

/** Where the system shows a native sheet, in points of the window. Null before the sheet is on the screen. */
export type SheetEdge = RefObject<Rect | null>

function placeOf(node: View) {
  const found: { place: Rect | null } = { place: null }
  node.measureInWindow((left, top, width, height) => { found.place = { left, top, width, height } })
  return found.place
}

function createAnchors(outer: SceneAnchors | null, edge?: SheetEdge): SceneAnchors {
  const nodes = new Map<string, View[]>()
  const last = (key: string) => nodes.get(key)?.at(-1)
  return {
    register: (name, index, node) => {
      const key = `${name}:${index}`
      nodes.set(key, [...(nodes.get(key) ?? []), node])
      return () => { nodes.set(key, (nodes.get(key) ?? []).filter((one) => one !== node)) }
    },
    measure: (name, index = 0) => {
      if (edge && name === 'sheet') return edge.current
      const node = last(`${name}:${index}`)
      if (!node) return outer?.measure(name, index) ?? null
      const place = placeOf(node)
      const head = last('sheet:0')
      if (!place || !edge || !head) return place
      return edge.current && { ...place, top: place.top + edge.current.top - (placeOf(head)?.top ?? 0) }
    },
  }
}

const SceneAnchorsContext = createContext<SceneAnchors>(createAnchors(null))

/**
 * Holds the places of one screen, so that a screen below it keeps its own. The layout does not know where the system puts a native
 * sheet, so a sheet gives its `edge`.
 */
export function SceneStage({ edge, children }: Readonly<{ edge?: SheetEdge; children: ReactNode }>) {
  const outer = useContext(SceneAnchorsContext)
  const [anchors] = useState(() => createAnchors(outer, edge))
  return <SceneAnchorsContext.Provider value={anchors}>{children}</SceneAnchorsContext.Provider>
}

/** The ref of a part that Orbit stands on, looks at or goes to. Give the part `collapsable={false}`. A part that leaves late takes only its own place away. */
export function useSceneAnchor(name: SceneAnchorName, index = 0) {
  const { register } = useContext(SceneAnchorsContext)
  return useCallback((node: View | null) => (node ? register(name, index, node) : undefined), [index, name, register])
}

/** Tells the scene that the parts of the screen moved, such as in a scroll. */
export function useSceneMoved() {
  const host = useContext(SceneHostContext)
  return host?.moved
}

/** The place of Orbit on a screen. `talk` makes Orbit a control that opens the conversation. */
export function SceneSlot({ scene, talk = false }: Readonly<{ scene: SceneSpec | undefined; talk?: boolean }>) {
  const host = useContext(SceneHostContext)
  const { measure } = useContext(SceneAnchorsContext)
  const layer = useContext(SceneLayerContext)
  const { currentTheme, savedTheme } = useAppTheme()
  const inFront = useIsScreenInFront()
  const [owner] = useState(() => ({}))
  const page = savedTheme === 'light' ? 'light' : 'dark'
  const over = currentTheme === 'orange' ? 'orange' : page
  const wanted = Boolean(scene) && inFront
  // WHY: Hiding a tab with Suspense must release its scene and restore it on return. https://react.dev/reference/react/Suspense#caveats
  useLayoutEffect(() => {
    if (!wanted || !scene) return
    host?.show(owner, { spec: scene, mode: scene.flip ? 'flip' : over, paper: page, measure, talk, layer })
  })
  useLayoutEffect(() => {
    if (!wanted) return
    return () => { host?.hide(owner) }
  }, [host, owner, wanted])
  return null
}

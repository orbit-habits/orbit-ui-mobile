'use client'

import { createStore, useStore, type StoreApi } from 'zustand'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SceneSlot } from '@/components/kit/scene-slot'

export type DaySceneStore = StoreApi<{ scene: SceneSpec | null }>

const HOME: SceneSpec = { act: 'home' }
const PICK: SceneSpec = { act: 'guide', options: { target: 'sky', size: 1.6 } }

/** Holds the scene of the day outside the page, so that a turn of the wheel renders the scene and never the page. */
export function createDayScene(): DaySceneStore {
  return createStore(() => ({ scene: null as SceneSpec | null }))
}

/** Orbit on the Today page: it turns with the day, it waits at home on a list, and it guides a selection. */
export function DayScene({ store, select }: Readonly<{ store: DaySceneStore; select: boolean }>) {
  const scene = useStore(store, (state) => state.scene)
  return <SceneSlot scene={select ? PICK : scene ?? HOME} talk />
}

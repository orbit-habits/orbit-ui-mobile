'use client'

import { createStore, useStore, type StoreApi } from 'zustand'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SceneSlot } from '@/components/kit/scene-slot'
import { PICK_SCENE } from '@/components/kit/page-skeleton'

export type DaySceneStore = StoreApi<{ scene: SceneSpec | null }>

const HOME: SceneSpec = { act: 'home' }

/** Holds the scene of the day outside the page, so that a turn of the wheel renders the scene and never the page. */
export function createDayScene(): DaySceneStore {
  return createStore(() => ({ scene: null as SceneSpec | null }))
}

/** Orbit on the Today page: it turns with the day, it waits at home on a list, and it guides a selection and the list of Today. */
export function DayScene({ store, pick }: Readonly<{ store: DaySceneStore; pick: boolean }>) {
  const scene = useStore(store, (state) => state.scene)
  return <SceneSlot scene={pick ? PICK_SCENE : scene ?? HOME} talk />
}

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { actOf, Player, Stage, type Renderer, type SceneSpec, type Solid } from '../index.js'
import { phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))

interface Part extends Solid { visible: boolean; shade?: boolean; habit?: string; children: Part[] }

/** A surface that keeps, for each picture, the parts that it shows: Orbit, its shadow, the objects and their shadows. */
function watchingSurface(stage: Stage) {
  const pictures: { orbit: boolean; shadows: number; objects: number }[] = []
  const parts = () => (stage.scene as unknown as { children: Part[] }).children
  const renderer = {
    render: () => {
      const shown = parts().filter((part) => part.visible)
      pictures.push({
        orbit: shown.includes((stage.star as { group: Part }).group),
        shadows: shown.filter((part) => part.shade).length,
        objects: shown.filter((part) => part.habit !== undefined || part.children.some((child) => child.habit !== undefined)).length,
      })
    },
  } as unknown as Renderer
  return { renderer, pictures }
}

async function staged(spec: SceneSpec) {
  const page = phone(['day-circle'])
  const stage = new Stage({ adapter: { size: page.size, measure: page.measure }, act: actOf(spec) })
  await stage.build(null, read)
  stage.frame(1, { exact: true })
  return stage
}

describe('the still picture that a page keeps under a sheet', () => {
  it.each([
    ['an object next to Orbit', { act: 'beside', options: { target: 'sky', name: 'glass' } }, 1],
    ['the object of a habit page, with Orbit on its day', { act: 'thing', options: { target: 'hub', name: 'bottle', with: [{ act: 'perch', options: { target: 'day-circle', size: 0.42 } }] } }, 0],
  ] as const)('shows %s without Orbit and without its shadow', async (_, spec, objectShadows) => {
    const stage = await staged(spec as SceneSpec)
    const { renderer, pictures } = watchingSurface(stage)
    stage.render(renderer, 390, 780)
    const seen = stage.renderObjects(renderer, 390, 780)
    expect(seen).not.toBeNull()
    expect(pictures[1]).toMatchObject({ orbit: false, shadows: objectShadows })
    expect(pictures[1]!.objects).toBeGreaterThan(0)
    stage.render(renderer, 390, 780)
    expect(pictures[2], 'the next picture has Orbit and every shadow again').toEqual(pictures[0])
  })

  it('draws nothing for a page with Orbit alone', async () => {
    const stage = await staged({ act: 'perch', options: { target: 'title' } })
    const { renderer, pictures } = watchingSurface(stage)
    expect(stage.renderObjects(renderer, 390, 780)).toBeNull()
    expect(pictures).toEqual([])
  })
})

it('goes on from the second that it gets, so a page that comes back from under a sheet does not start again', async () => {
  const stage = await staged({ act: 'beside', options: { target: 'sky', name: 'glass' } })
  let time = 1000
  const player = new Player({ stage, renderer: watchingSurface(stage).renderer, from: 4.2, now: () => time, pixels: () => ({ width: 390, height: 780 }), frame: () => 1, cancel: () => {} }).start()
  ;(player as unknown as { loop: () => void }).loop()
  expect(stage.t).toBeCloseTo(4.2, 3)
  time += 500
  ;(player as unknown as { loop: () => void }).loop()
  expect(stage.t).toBeCloseTo(4.7, 3)
})

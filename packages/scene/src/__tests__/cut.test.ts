import { describe, expect, it } from 'vitest'
import { actOf, Player, Stage, UNIT, type Renderer } from '../index.js'
import { phone } from './screens'

interface Part { visible: boolean; shade?: boolean; position: { y: number }; ink: { opacity: number } }

/** Orbit stands after its hello (second 3) on the sky of a light page, and the window shows nothing above `top`, as under the header of a scrolled page. */
async function helloUnder(top: number) {
  const page = phone()
  const stage = new Stage({ adapter: { size: page.size, measure: page.measure }, act: actOf({ act: 'hello', options: { target: 'sky' } }), mode: 'light', paper: 'light' })
  await stage.build(null, async () => new Uint8Array())
  const renderer = { render: () => {} } as unknown as Renderer
  const player = new Player({ stage, renderer, now: () => 5000, from: 3, pixels: () => ({ width: 390, height: 780 }), frame: () => 1, cancel: () => {}, view: () => ({ left: 0, top, right: 390, bottom: 780 }) }).start()
  ;(player as unknown as { loop: () => void }).loop()
  const shadow = (stage.scene as unknown as { children: Part[] }).children.find((part) => part.shade)!
  return { shown: shadow.visible ? shadow.ink.opacity : 0, ground: stage.high / 2 - shadow.position.y * UNIT }
}

describe('the ground shadow of Orbit under the line where the window cuts the scene', () => {
  it('shows the shadow when nothing is cut', async () => {
    expect((await helloUnder(0)).shown).toBeGreaterThan(0.1)
  })

  it('keeps the whole shadow while the cut is far above the ground of Orbit', async () => {
    const { ground, shown } = await helloUnder(0)
    expect((await helloUnder(ground - 120)).shown).toBeCloseTo(shown, 5)
  })

  it('takes the shadow away with Orbit when the cut reaches the ground that Orbit stands on', async () => {
    const { ground } = await helloUnder(0)
    expect((await helloUnder(ground)).shown).toBe(0)
    expect((await helloUnder(ground + 40)).shown).toBe(0)
  })

  it('fades the shadow while the cut passes over it', async () => {
    const { ground, shown } = await helloUnder(0)
    const half = (await helloUnder(ground - 6)).shown
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(shown)
  })
})

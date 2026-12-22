import { StyleSheet, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sharedValues, withDelayCalls, withTimingCalls } from '@/test-mocks/react-native-reanimated'
import { EntranceText, EntranceView, type EntranceMotion } from '@/components/ui/entrance'
import { renderNavigation } from './navigation-render'

const MOTION: EntranceMotion = { shiftX: 24, shiftY: 12, scaleFrom: 0.5, duration: 220, delay: 40, easing: [0.2, 0, 0, 1] }

function loseEveryFrame() { sharedValues.at(-1)!.value = 0 }

function draw(motion: EntranceMotion | undefined, framesLost = false) {
  const tree = renderNavigation(<EntranceView testID="part" motion={motion} style={{ padding: 8 }}><Text>Undo</Text></EntranceView>)
  if (framesLost) loseEveryFrame()
  const style = StyleSheet.flatten(tree.hosts().find((node) => node.props.testID === 'part')!.props.style as object) as { opacity: number; padding: number; transform: object[] }
  return { tree, style }
}

function clearCalls() { withTimingCalls.length = 0; withDelayCalls.length = 0 }
beforeEach(clearCalls)
afterEach(clearCalls)

describe('the entrance of a part on the phone', () => {
  it('draws a part that can be read when no frame of its animation runs', () => {
    const { tree, style } = draw(MOTION, true)
    expect(style.opacity).toBeGreaterThanOrEqual(0.6)
    expect(style.padding).toBe(8)
    expect(style.transform).toEqual([{ translateX: 24 }, { translateY: 12 }, { scale: 0.5 }])
    tree.unmount()
  })

  it('moves the part to its place once, with its delay, duration and curve', () => {
    const { tree } = draw(MOTION)
    expect(withTimingCalls).toMatchObject([{ value: 1, config: { duration: 220 } }])
    expect(withDelayCalls).toMatchObject([{ delayMs: 40 }])
    tree.update(<EntranceView testID="part" motion={{ ...MOTION, shiftX: -24 }}><Text>Undo</Text></EntranceView>)
    expect(withTimingCalls, 'a new render does not start the entrance again').toHaveLength(1)
    tree.unmount()
  })

  it('draws a part with no motion in its place at once', () => {
    const { tree, style } = draw(undefined)
    expect(style).toMatchObject({ opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] })
    expect(withTimingCalls).toHaveLength(0)
    tree.unmount()
  })

  it('gives a text the same first frame as a view', () => {
    const tree = renderNavigation(<EntranceText testID="words" motion={MOTION}>Undo</EntranceText>)
    loseEveryFrame()
    expect(StyleSheet.flatten(tree.hosts().find((node) => node.props.testID === 'words')!.props.style as object)).toMatchObject({ opacity: expect.closeTo(0.6) })
    tree.unmount()
  })
})

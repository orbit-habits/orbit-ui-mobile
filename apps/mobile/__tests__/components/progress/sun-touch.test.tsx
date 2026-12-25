import React from 'react'
import { expect, it, vi } from 'vitest'
import { sunRayShape } from '@orbit/shared/utils'
import { SunChart } from '@/components/progress/sun'

const TestRenderer = require('react-test-renderer')

it('reads the day under the finger, on a short ray and on the body of a long one', () => {
  const rays = Array.from({ length: 30 }, (_, index) => ({ key: `day-${index}`, startDate: `day-${index}`, ...sunRayShape(index, 30, index < 2 ? 0 : 1, 300, 60), rate: index < 2 ? 0 : 1, last: false, reading: `Day ${index}` }))
  const onSelect = vi.fn()
  let tree: any
  TestRenderer.act(() => { tree = TestRenderer.create(<SunChart rays={rays} label="Sun" size={270} box={300} hole={60} onSelect={onSelect} />) })
  const touch = tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.testID === 'sun-touch')[0]
  const press = (x: number, y: number) => TestRenderer.act(() => { touch.props.onPress({ nativeEvent: { locationX: x * 0.9, locationY: y * 0.9 } }) })
  press(rays[0]!.to[0], rays[0]!.to[1])
  expect(onSelect).toHaveBeenLastCalledWith('day-0')
  press((rays[9]!.from[0] + rays[9]!.to[0]) / 2, (rays[9]!.from[1] + rays[9]!.to[1]) / 2)
  expect(onSelect).toHaveBeenLastCalledWith('day-9')
})

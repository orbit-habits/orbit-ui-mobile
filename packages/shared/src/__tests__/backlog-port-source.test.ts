import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  neutralColors,
  statusConstants,
} from '../theme/neutral-ramp'
import { repositoryRoot } from '../test-support/repository-root'

function toRgb(color: string): [number, number, number] {
  if (color.startsWith('#')) {
    return [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16)) as [number, number, number]
  }
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
  if (!channels || channels.length !== 3) throw new Error(`Unsupported color: ${color}`)
  return channels as [number, number, number]
}

function composite(foreground: string, background: string): [number, number, number] {
  const foregroundRgb = toRgb(foreground)
  const backgroundRgb = toRgb(background)
  const alpha = Number(foreground.match(/[\d.]+/g)?.[3] ?? 1)
  return foregroundRgb.map((channel, index) =>
    Math.round(channel * alpha + backgroundRgb[index]! * (1 - alpha)),
  ) as [number, number, number]
}

function contrast(foreground: string, background: [number, number, number]): number {
  const luminance = (channels: [number, number, number]) => channels
    .map((channel) => channel / 255)
    .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index]!, 0)
  const first = luminance(toRgb(foreground))
  const second = luminance(background)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function productionSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (
      entry.name === '__tests__' ||
      entry.name === 'node_modules' ||
      entry.name === '.next' ||
      entry.name === 'test-mocks' ||
      entry.name.endsWith('.config.ts')
    ) {
      return []
    }
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) return productionSources(path)
    return /\.(?:css|ts|tsx)$/.test(entry.name) && !/\.(?:test|spec)\./.test(entry.name)
      ? [path]
      : []
  })
}

describe('main backlog ports', () => {
  it('keeps web bad-status text aligned with shared AA roles', () => {
    const themeDom = readFileSync(join(repositoryRoot, 'apps/web/lib/theme-dom.ts'), 'utf8')
    expect(themeDom).toContain("'--status-bad-text': status.badText")

    const darkElevated = composite(neutralColors.dark.bgElev2, neutralColors.dark.bg)
    expect(contrast(statusConstants.dark.badText, darkElevated)).toBeGreaterThanOrEqual(4.5)
  })
  it.each([
    'apps/web/components/habits/habit-list.tsx',
    'apps/web/components/habits/habit-checklist.tsx',
  ])('gives every server-rendered DndContext a stable React id in %s', (path) => {
    const sources = path.endsWith('/habit-list.tsx')
      ? [path, 'apps/web/components/habits/use-habit-list-state.ts']
      : [path]
    const source = sources.map((owner) => readFileSync(join(repositoryRoot, owner), 'utf8')).join('\n')
    expect(source).toMatch(/const dndContextId = useId\(\)/)
    if (!path.endsWith('/habit-list.tsx')) {
      expect(source).toMatch(/<DndContext\s+id=\{dndContextId\}/)
      return
    }
    // WHY: the habit list loads its drag engine on first use, so its DndContext lives in sortable-list.tsx and gets the id as a prop. https://github.com/orbit-habits/orbit-tickets/issues/3230
    const engine = readFileSync(join(repositoryRoot, 'apps/web/components/habits/habit-list/sortable-list.tsx'), 'utf8')
    expect(source).toMatch(/<SortableHabitList\s+id=\{dndContextId\}/)
    expect(engine).toMatch(/<DndContext\s+id=\{id\}/)
  })

  it('contains no decorative gradient implementation', () => {
    const sources = [
      ...productionSources(join(repositoryRoot, 'apps/web')),
      ...productionSources(join(repositoryRoot, 'apps/mobile')),
      ...productionSources(join(repositoryRoot, 'packages/shared/src')),
    ]
    const offenders = sources.filter((path) => {
      return /GradientTop|gradient-header|gradientHeader(?:From|To)|(?:linear|radial|conic)-gradient|(?:Linear|Radial)Gradient/.test(
        readFileSync(path, 'utf8'),
      )
    })
    expect(offenders).toEqual([])
  })
})

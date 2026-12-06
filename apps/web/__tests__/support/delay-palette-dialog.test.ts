import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import vitestConfig from '../../vitest.config'
import { delayPaletteDialog } from './delay-palette-dialog.mjs'

const PALETTE_DIALOG_ID = '/repo/apps/web/components/command/command-palette-dialog.tsx'

const projectPluginNames = (name: string) => {
  const project = vitestConfig.test?.projects?.find(
    (entry) => typeof entry === 'object' && 'test' in entry && entry.test?.name === name,
  )
  const plugins = project && typeof project === 'object' && 'plugins' in project ? [project.plugins].flat(3) : []
  return plugins.flatMap((plugin) => (plugin && typeof plugin === 'object' && 'name' in plugin ? [plugin.name] : []))
}

const transform = (source: string, moduleId: string) => {
  const hook = (delayPaletteDialog() as Plugin).transform
  if (typeof hook !== 'function') throw new Error('The delay plugin must have a transform function')
  return Reflect.apply(hook, {}, [source, moduleId]) as string | undefined
}

describe('palette dialog import delay', () => {
  it.each(['jsdom', 'chromium'])('delays the palette dialog import in the %s project', (name) => {
    expect(projectPluginNames(name)).toContain('delay-palette-dialog')
  })

  it.each([PALETTE_DIALOG_ID, `${PALETTE_DIALOG_ID}?v=1`, PALETTE_DIALOG_ID.replaceAll('/', '\\')])(
    'waits 1500 ms before the dialog module %s runs and keeps its line numbers',
    (moduleId) => {
      const source = "import a from 'a'\nexport default a\n"
      const delayed = transform(source, moduleId)

      expect(delayed).toBe(`await new Promise((resolve) => setTimeout(resolve, 1500)); ${source}`)
      expect(delayed?.split('\n')).toHaveLength(source.split('\n').length)
    },
  )

  it('leaves every other module unchanged', () => {
    expect(transform('export {}', '/repo/apps/web/components/command/command-palette.tsx')).toBeUndefined()
  })
})

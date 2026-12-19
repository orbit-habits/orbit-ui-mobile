// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { splitRouteGroupShells } from '../../next.config'

type CacheGroup = {
  name: string
  enforce: boolean
  chunks: (chunk: { name?: string }) => boolean
  test: (module: unknown, context: { chunkGraph: { getModuleChunks: () => { name?: string }[] } }) => boolean
}

function clientGroups() {
  const config = { optimization: { splitChunks: { cacheGroups: {} as Record<string, unknown> } } }
  splitRouteGroupShells(config, { isServer: false })
  return config.optimization.splitChunks.cacheGroups as { 'shell(app)': CacheGroup; 'shell(onboarding)': CacheGroup }
}

function holds(group: CacheGroup, chunkNames: (string | undefined)[]) {
  return group.test({}, { chunkGraph: { getModuleChunks: () => chunkNames.map((name) => ({ name })) } })
}

describe('route group shell chunks on web', () => {
  it('puts a module of the app layout that Today also imports in one app-shell chunk', () => {
    const app = clientGroups()['shell(app)']

    expect(app).toMatchObject({ name: 'app-shell', enforce: true })
    expect(holds(app, ['app/(app)/layout', 'app/(app)/(today)/page', 'app/(onboarding)/onboarding/page'])).toBe(true)
  })

  it('takes the module only from the chunks of its route group', () => {
    const app = clientGroups()['shell(app)']

    expect(app.chunks({ name: 'app/(app)/(today)/page' })).toBe(true)
    expect(app.chunks({ name: 'app/(onboarding)/layout' })).toBe(false)
    expect(app.chunks({})).toBe(false)
  })

  it('leaves a module of the root layout and a page-only module where webpack puts them', () => {
    const app = clientGroups()['shell(app)']

    expect(holds(app, ['app/layout', 'app/(app)/layout', 'app/(app)/(today)/page'])).toBe(false)
    expect(holds(app, ['app/(app)/(today)/page', 'app/(app)/calendar/page'])).toBe(false)
  })

  it('gives onboarding its own shell chunk', () => {
    const onboarding = clientGroups()['shell(onboarding)']

    expect(onboarding.name).toBe('onboarding-shell')
    expect(holds(onboarding, ['app/(onboarding)/layout', 'app/(onboarding)/onboarding/page'])).toBe(true)
  })

  it('changes no server build', () => {
    const config = { optimization: { splitChunks: { cacheGroups: {} } } }

    splitRouteGroupShells(config, { isServer: true })

    expect(config.optimization.splitChunks.cacheGroups).toEqual({})
  })
})

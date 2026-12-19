import * as Sentry from '@sentry/react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startAndroidUpdate } from '@/hooks/use-version-check'

const mocks = vi.hoisted(() => ({ startUpdate: vi.fn() }))

vi.mock('sp-react-native-in-app-updates', () => ({
  default: class {
    startUpdate = mocks.startUpdate
  },
  IAUUpdateKind: { FLEXIBLE: 0, IMMEDIATE: 1 },
  IAUInstallStatus: { INSTALLED: 4, FAILED: 5, CANCELED: 6, DOWNLOADED: 11 },
}))

describe('startAndroidUpdate failure', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reports a Play update that does not start', async () => {
    const failure = new Error('Install Error(-100)')
    mocks.startUpdate.mockRejectedValueOnce(failure)

    await startAndroidUpdate({ immediate: true })

    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { operation: 'android_update_start' } })
  })

  it('does not report a Play service that is unavailable', async () => {
    mocks.startUpdate.mockRejectedValueOnce(new Error('Install Error(-6)'))

    await startAndroidUpdate()

    expect(Sentry.captureException).not.toHaveBeenCalled()
  })
})

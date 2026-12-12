import { isNetworkUnavailableError } from '@orbit/shared/utils'
import * as Sentry from '@sentry/nextjs'
import { createConfigCache, type ConfigCache } from '@orbit/shared/query'

import { FLAGS_STORAGE_KEY } from './flags-storage-key'

export const configCache: ConfigCache = createConfigCache((error) => {
  if (!isNetworkUnavailableError(error)) Sentry.captureException(error)
}, undefined, {
  read: () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(FLAGS_STORAGE_KEY)),
  write: (value) => { if (typeof localStorage !== 'undefined') localStorage.setItem(FLAGS_STORAGE_KEY, value) },
})

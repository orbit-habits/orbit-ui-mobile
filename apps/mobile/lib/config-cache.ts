import { isNetworkUnavailableError } from '@orbit/shared/utils'
import * as Sentry from '@sentry/react-native'
import { createConfigCache, type ConfigCache } from '@orbit/shared/query'
import * as SecureStore from 'expo-secure-store'

const CONFIG_KEY = 'account_config'
const FLAGS_KEY = 'last_known_flags'

export const configCache: ConfigCache = createConfigCache((error) => {
  if (!isNetworkUnavailableError(error)) Sentry.captureException(error)
}, {
  read: () => SecureStore.getItemAsync(CONFIG_KEY),
  write: (value) => SecureStore.setItemAsync(CONFIG_KEY, value),
  clear: () => SecureStore.deleteItemAsync(CONFIG_KEY),
}, {
  read: () => SecureStore.getItem(FLAGS_KEY),
  write: (value) => SecureStore.setItem(FLAGS_KEY, value),
})

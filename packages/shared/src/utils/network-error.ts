export { isNetworkUnavailableError } from './error-utils'

export class AuthRefreshNetworkError extends TypeError {
  constructor() {
    super('Network request failed')
    this.name = 'AuthRefreshNetworkError'
  }
}

export const OFFLINE_CHANGE_CODE = 'OFFLINE_CHANGE'

/**
 * A change that the web refuses before it leaves, because the browser has no connection and the change cannot wait in this browser.
 * It reads as a lost connection to the code that retries, and `getFriendlyErrorKey` gives it `errors.offlineChange` (#3160).
 */
export class OfflineChangeError extends TypeError {
  readonly code = OFFLINE_CHANGE_CODE
  constructor() {
    super('Failed to fetch')
    this.name = 'OfflineChangeError'
  }
}

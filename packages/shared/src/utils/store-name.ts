export type StoreName = 'appStore' | 'googlePlay' | 'web'

/**
 * The store that bills a subscription and takes a rating on a platform. It is the `store` argument of the texts that name the
 * store: iPhone and iPad name the App Store, Android names Google Play, and the web names neither.
 */
export function getStoreName(platform: string): StoreName {
  if (platform === 'ios') return 'appStore'
  if (platform === 'android') return 'googlePlay'
  return 'web'
}

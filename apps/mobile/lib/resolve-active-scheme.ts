import type { ColorScheme } from '@orbit/shared/theme'
import type { Profile } from '@orbit/shared/types/profile'

/**
 * Returns the app accent once the profile loads, or null before it loads so
 * the caller keeps its default.
 */
export function resolveActiveScheme(
  profile: Pick<Profile, 'colorScheme' | 'hasProAccess'> | null | undefined,
): ColorScheme | null {
  if (profile) return 'orange'
  return null
}

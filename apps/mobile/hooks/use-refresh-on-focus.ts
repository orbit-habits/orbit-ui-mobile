import { useCallback, useRef } from 'react'
import { useFocusEffect } from 'expo-router'
import type { QueryKey } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'

const blurredTabs = new Set<readonly QueryKey[]>()

/** The data of the tabs that stay mounted while another screen shows. */
export function queryKeysOfBlurredTabs(): QueryKey[] {
  return [...blurredTabs].flatMap((queryKeys) => queryKeys)
}

/**
 * Reads the stale data of a mounted tab again when the tab gets focus. The first focus is the mount,
 * which already reads. A read that is in flight stays, as it does when a web destination mounts.
 * From blur to focus, `queryKeysOfBlurredTabs` names the keys, so a log leaves them to this read.
 * `queryKeys` must keep its identity between renders.
 * https://tanstack.com/query/v5/docs/framework/react/react-native
 */
export function useRefreshOnFocus(queryKeys: readonly QueryKey[]) {
  const isFirstFocus = useRef(true)

  useFocusEffect(
    useCallback(() => {
      blurredTabs.delete(queryKeys)
      const blur = () => { blurredTabs.add(queryKeys) }
      if (isFirstFocus.current) {
        isFirstFocus.current = false
        return blur
      }
      for (const queryKey of queryKeys) {
        void queryClient.refetchQueries({ queryKey, stale: true, type: 'active' }, { cancelRefetch: false })
      }
      return blur
    }, [queryKeys]),
  )
}

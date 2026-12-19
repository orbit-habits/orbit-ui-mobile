import { useCallback, useRef } from 'react'
import { useFocusEffect } from 'expo-router'
import type { QueryKey } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'

/**
 * Reads the stale data of a mounted tab again when the tab gets focus. The first focus is the mount,
 * which already reads. A read that is in flight stays, as it does when a web destination mounts.
 * `queryKeys` must keep its identity between renders.
 * https://tanstack.com/query/v5/docs/framework/react/react-native
 */
export function useRefreshOnFocus(queryKeys: readonly QueryKey[]) {
  const isFirstFocus = useRef(true)

  useFocusEffect(
    useCallback(() => {
      if (isFirstFocus.current) {
        isFirstFocus.current = false
        return
      }
      for (const queryKey of queryKeys) {
        void queryClient.refetchQueries({ queryKey, stale: true, type: 'active' }, { cancelRefetch: false })
      }
    }, [queryKeys]),
  )
}

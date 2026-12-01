import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { SHELL_ROOT_PATHS } from '@orbit/shared/utils'

/** A full prefetch loads each destination's segments and JavaScript chunks before the click, also when the navigation bar is hidden. */
export function prefetchDestinations(router: Pick<AppRouterInstance, 'prefetch'>) {
  for (const route of SHELL_ROOT_PATHS) router.prefetch(route, { kind: PrefetchKind.FULL })
}

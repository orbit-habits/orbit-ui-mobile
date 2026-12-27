import { dismissNotificationDeleteNotices } from '../utils/pending-notification-deletes'
import { notifyToastNavigation } from './toast-lifecycle-core'

export interface AppToastNavigationAdapters {
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  useRef: <Value>(initial: Value) => { current: Value }
  dismissAllToasts: () => void
}

export function createUseAppToastNavigation(adapters: AppToastNavigationAdapters) {
  return function useAppToastNavigation(pathname: string | null): void {
    const previousPathname = adapters.useRef(pathname)
    adapters.useEffect(() => {
      if (previousPathname.current === pathname) return
      previousPathname.current = pathname
      adapters.dismissAllToasts()
      dismissNotificationDeleteNotices()
      notifyToastNavigation()
    }, [pathname])
  }
}

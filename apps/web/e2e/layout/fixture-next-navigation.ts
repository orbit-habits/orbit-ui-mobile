const router = { push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} }

/** The layout fixture mounts no Next app router, so the router hooks return a router that does nothing. */
export function useRouter() { return router }
export function usePathname() { return '/login' }
export function useSearchParams() { return new URLSearchParams() }
export function useParams() { return {} }
export function redirect(): never { throw new Error('redirect in a layout fixture') }
export function notFound(): never { throw new Error('notFound in a layout fixture') }
export function unstable_isUnrecognizedActionError() { return false }
export function useSelectedLayoutSegment() { return null }
export function useSelectedLayoutSegments() { return [] }

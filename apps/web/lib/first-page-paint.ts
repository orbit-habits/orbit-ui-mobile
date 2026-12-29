/** The element after the page content in the HTML. The first paint of a page that the server draws for a new person waits for it. */
export const FIRST_PAGE_END_ID = 'orbit-first-page-end'

const WHOLE_PAGE_PATHS = new Set(['/login', '/onboarding'])

// WHY: a slow phone paints a half-read page, and the rest of the HTML then pushes its title up. `rel=expect` holds the first paint until the end of the content is read: https://html.spec.whatwg.org/multipage/links.html#link-type-expect
export function holdsPaintForWholePage(pathname: string | null): boolean {
  return pathname !== null && WHOLE_PAGE_PATHS.has(pathname)
}

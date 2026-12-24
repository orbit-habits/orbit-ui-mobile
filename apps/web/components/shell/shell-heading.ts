export function getShellHeading(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-shell-scroller] h1'))
    .find((heading) => !heading.closest('[hidden], [inert]'))
}

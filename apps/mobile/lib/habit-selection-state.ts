export function shouldResetSelectionForViewChange(
  previousView: string,
  nextView: string,
): boolean {
  return previousView !== nextView
}

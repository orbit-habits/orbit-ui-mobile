/** How many of the leading ways fit on one line. A way without a measured width stops the count. */
export function fittingWays(widths: readonly (number | undefined)[], availableWidth: number, gap: number): number {
  let used = 0
  let count = 0
  for (const width of widths) {
    if (width === undefined) break
    const next = used + (count > 0 ? gap : 0) + width
    if (next > availableWidth) break
    used = next
    count += 1
  }
  return count
}

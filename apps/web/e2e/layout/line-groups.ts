/** The items that stand on one line of the page, line by line from the top. `topOf` gives the place of an item in px. */
export function lineGroups<Item>(items: readonly Item[], topOf: (item: Item) => number): Item[][] {
  const lines = new Map<number, Item[]>()
  for (const item of items) lines.set(Math.round(topOf(item)), [...(lines.get(Math.round(topOf(item))) ?? []), item])
  return [...lines.values()]
}

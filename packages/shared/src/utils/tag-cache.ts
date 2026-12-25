import type { HabitScheduleChild, HabitScheduleItem, HabitTag } from '../types/habit'
import { mapKeepingSame } from './habit-optimistic'

interface TagSummary {
  id: string
  name: string
  color: string
}

export function appendTag<TTag extends TagSummary>(
  tags: TTag[] | undefined,
  tag: TTag,
): TTag[] | undefined {
  if (!tags) return tags
  return [...tags, tag]
}

export function updateTagInList<TTag extends TagSummary>(
  tags: TTag[] | undefined,
  tagId: string,
  patch: Partial<TTag>,
): TTag[] | undefined {
  if (!tags) return tags
  return tags.map((tag) => (tag.id === tagId ? { ...tag, ...patch } : tag))
}

export function removeTagFromList<TTag extends TagSummary>(
  tags: TTag[] | undefined,
  tagId: string,
): TTag[] | undefined {
  if (!tags) return tags
  return tags.filter((tag) => tag.id !== tagId)
}

type TaggedHabit = HabitScheduleItem | HabitScheduleChild

function mapNodeTags<T extends TaggedHabit>(node: T, mapper: (node: TaggedHabit) => HabitTag[]): T {
  const mapped = mapper(node)
  const tags = mapped.length === node.tags.length && mapped.every((tag, index) => tag === node.tags[index]) ? node.tags : mapped
  const children = mapKeepingSame(node.children, (child) => mapNodeTags(child, mapper))
  return tags === node.tags && children === node.children ? node : { ...node, tags, children }
}

/** Changes the tags of each habit of the list. A habit whose tags stay the same keeps its object. */
export function mapHabitTagReferences(
  items: HabitScheduleItem[] | undefined,
  mapper: (tags: HabitTag[]) => HabitTag[],
): HabitScheduleItem[] | undefined {
  return items && mapKeepingSame(items, (item) => mapNodeTags(item, ({ tags }) => mapper(tags)))
}

export function setHabitTags(
  items: HabitScheduleItem[] | undefined,
  habitId: string,
  tags: HabitTag[],
): HabitScheduleItem[] | undefined {
  return items && mapKeepingSame(items, (item) => mapNodeTags(item, (node) => node.id === habitId ? tags : node.tags))
}

export function resolveHabitTags<TTag extends TagSummary>(
  availableTags: readonly TTag[],
  tagIds: readonly string[],
): HabitTag[] {
  const tagMap = new Map(availableTags.map((tag) => [tag.id, tag]))

  return tagIds
    .map((tagId) => tagMap.get(tagId))
    .filter((tag): tag is TTag => tag !== undefined)
    .map((tag) => ({
      id: tag.id,
      name: tag.name,
      color: tag.color,
    }))
}

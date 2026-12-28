import { z } from 'zod'
import type { PendingOperationChange, PendingOperationSubItem } from '../types/ai'

const subHabitSchema = z.looseObject({
  title: z.string(),
  emoji: z.string().nullable().optional(),
  due_time: z.string().nullable().optional(),
  frequency_unit: z.string().nullable().optional(),
  frequency_quantity: z.number().nullable().optional(),
  is_bad_habit: z.boolean().optional(),
  is_general: z.boolean().optional(),
  is_flexible: z.boolean().optional(),
})

const storedChildSchema = z.looseObject({ emoji: z.string().nullable().optional() })

function storedChildEmojis(oldValue: string | null): readonly (string | null | undefined)[] {
  if (!oldValue) return []
  let stored: unknown
  try {
    stored = JSON.parse(oldValue)
  } catch {
    return []
  }
  return Array.isArray(stored) ? stored.map((child) => storedChildSchema.safeParse(child).data?.emoji) : []
}

interface NamedSubHabit { title: string; storedEmoji?: string; fields: PendingOperationChange[] }

function pendingOperationSubHabits(fields: readonly PendingOperationChange[]): readonly NamedSubHabit[] {
  const field = fields.find((entry) => entry.field === 'sub_habits')
  if (!Array.isArray(field?.proposedValue)) return []
  const storedEmojis = storedChildEmojis(field.oldValue)
  return z.array(subHabitSchema).parse(field.proposedValue).map((child, index) => ({
    title: child.title,
    storedEmoji: child.habit_id == null ? undefined : storedEmojis[index] || undefined,
    fields: Object.entries(child).map(([name, value]) => ({
      entityId: field.entityId, entityName: child.title, field: name,
      oldValue: null, newValue: value == null ? null : typeof value === 'string' ? value : JSON.stringify(value), proposedValue: value,
      valueType: typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'number' : 'text',
      isEditable: false,
    })),
  }))
}

export interface PendingOperationSubRow {
  path: string
  /** 1 for an item directly inside the changed item. */
  depth: number
  entityId?: string
  title: string
  icon?: string
  fields: PendingOperationChange[]
  /** The item is inside already, and this change leaves it as it is. */
  stays: boolean
  /** The first of the items that stay, in one place. */
  opensStays: boolean
  /** The place in `sub_habits` of the change, for an item that the change names at the first level. */
  rejectIndex?: number
}

/**
 * Every item inside the changed item, at every level, in the order in which they stand. The items of `opened` show their own content, so the walk stops there.
 * An API that sends no `subItems` shows the named items only.
 */
export function pendingOperationSubRows(
  item: { fields: readonly PendingOperationChange[]; subItems?: readonly PendingOperationSubItem[] | null },
  opened: ReadonlySet<string> = new Set(),
): PendingOperationSubRow[] {
  const named = pendingOperationSubHabits(item.fields)
  if (!item.subItems?.length) return named.map((child, index) => namedRow(child, { name: child.title, state: 'new' }, String(index), 1, index))
  return treeRows(item.subItems, named, opened, { path: '', depth: 1, stays: false })
}

/** The IDs of all the items inside an item of a preview, at every level. */
export function pendingOperationSubItemIds(items: readonly PendingOperationSubItem[] | null | undefined): string[] {
  return (items ?? []).flatMap((item) => [...(item.entityId ? [item.entityId] : []), ...pendingOperationSubItemIds(item.subItems)])
}

function namedRow(child: NamedSubHabit | undefined, item: PendingOperationSubItem, path: string, depth: number, index: number): PendingOperationSubRow {
  return {
    path, depth, entityId: item.entityId ?? undefined, title: item.name, fields: child?.fields ?? [], stays: false, opensStays: false,
    icon: item.emoji || child?.fields.find((field) => field.field === 'emoji')?.newValue || child?.storedEmoji || undefined,
    rejectIndex: depth === 1 && child ? index : undefined,
  }
}

function treeRows(
  items: readonly PendingOperationSubItem[], named: readonly NamedSubHabit[], opened: ReadonlySet<string>,
  parent: Readonly<{ path: string; depth: number; stays: boolean }>,
): PendingOperationSubRow[] {
  return items.flatMap((item, index) => {
    const path = `${parent.path}${index}`
    const child = named[index]
    const stays = item.state === 'stays' && !child
    const row: PendingOperationSubRow = stays
      ? { path, depth: parent.depth, entityId: item.entityId ?? undefined, title: item.name, icon: item.emoji || undefined, fields: [], stays,
          opensStays: !parent.stays && index === named.length }
      : namedRow(child, item, path, parent.depth, index)
    if (item.entityId && opened.has(item.entityId)) return [row]
    return [row, ...treeRows(item.subItems ?? [], pendingOperationSubHabits(child?.fields ?? []), opened, { path: `${path}.`, depth: parent.depth + 1, stays })]
  })
}

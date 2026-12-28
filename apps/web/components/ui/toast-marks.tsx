import { Check } from '@/components/ui/icons'

/** The marks of a note that works or that is done, in their own module, so a note that must show with no connection needs no lazy chunk. */
export function WorkingMark() {
  return (
    <span className="flex items-center gap-1 text-[var(--fg-2)]" data-working-mark aria-hidden="true">
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
      <span className="size-1 rounded-full bg-current" />
    </span>
  )
}

export function DoneMark() {
  return (
    <span
      className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--fg-1)] text-[var(--bg)]"
      data-done-mark
      aria-hidden="true"
    >
      <Check size={16} strokeWidth={2.5} />
    </span>
  )
}

'use client'

import { useEffect, useRef, type FocusEvent } from 'react'
import { useTranslations } from 'next-intl'
import { CommandGroup, CommandInput } from 'cmdk'
import { ArrowLeft, Search } from '@/components/ui/icons'
import { Button } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'

export const GROUP_CLASS =
  'mb-2 [&_[cmdk-group-heading]]:px-0 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:text-[var(--fg-3)]'

const SKELETON_ROW_WIDTHS = ['62%', '48%', '71%'] as const

export function CommandHabitSkeleton({ heading }: Readonly<{ heading: string }>) {
  return (
    <CommandGroup forceMount heading={heading} className={GROUP_CLASS}>
      <div aria-hidden="true">
        {SKELETON_ROW_WIDTHS.map((width) => (
          <div key={width} className="flex min-h-[var(--touch-min)] items-center gap-3 px-3">
            <span className="size-6 shrink-0"><Skeleton variant="fill" grouped /></span>
            <span className="h-4" style={{ width }}><Skeleton variant="fill" grouped /></span>
          </div>
        ))}
      </div>
    </CommandGroup>
  )
}

export function CommandKeyHint({ keys, label }: Readonly<{ keys: readonly string[]; label: string }>) {
  return (
    <span className="flex items-center gap-2">
      {keys.map((key) => (
        <kbd key={key} data-keycap="" className="inline-grid h-[22px] min-w-[22px] place-items-center rounded-[6px] bg-[var(--bg-elev)] px-1 tabular-nums text-[12px] font-medium">{key}</kbd>
      ))}
      <span className="text-[13px] text-[var(--fg-3)]">{label}</span>
    </span>
  )
}

export function CommandSearchField({ search, setSearch, activePageLabel, onBack, searchMode = false, onFieldFocus, onFieldBlur }: Readonly<{
  search: string; setSearch: (value: string) => void; activePageLabel: string | null; onBack: () => void; searchMode?: boolean
  plain?: boolean
  onFieldFocus?: (event: FocusEvent<HTMLInputElement>) => void
  onFieldBlur?: () => void
}>) {
  const t = useTranslations()
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (activePageLabel !== null) inputRef.current?.focus()
  }, [activePageLabel])
  return (
      <div className="flex items-center gap-2 border-0 border-b-[1.5px] border-solid border-[var(--hairline-strong)] pb-1 focus-within:border-[var(--fg-1)]">
      {activePageLabel !== null && (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            label={t('common.back')}
            onClick={() => {
              onBack()
              inputRef.current?.focus()
            }}
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden />
          </Button>
          <span
            className="px-1 text-[13px] font-medium text-[var(--primary-text)]"
          >
            {activePageLabel}
          </span>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <CommandInput
            ref={inputRef}
            value={search}
            onValueChange={setSearch}
            onFocus={onFieldFocus}
            onBlur={onFieldBlur}
            placeholder={t(searchMode ? 'habits.moveParent.searchPlaceholder' : 'command.placeholder')}
                        className="h-[56px] min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-[length:var(--size-field)] font-semibold tracking-[-0.03em] text-[var(--fg-1)] caret-[var(--primary)] outline-none forced-colors:[outline:none] focus-visible:shadow-[0_0_0_var(--hairline-strong)] placeholder:text-[var(--fg-3)]"
          />
          <Search className="pointer-events-none size-5 shrink-0 text-[var(--fg-3)]" strokeWidth={2} aria-hidden />
        </div>
      </div>

      </div>
 )
}

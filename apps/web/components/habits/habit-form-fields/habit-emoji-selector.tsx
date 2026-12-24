import { ToolPill } from '@/components/kit/tool-pill'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useState, useMemo, useCallback } from 'react'
import { X, Smile, Trash2 } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { HABIT_EMOJI_CATEGORIES, filterHabitEmojiCategories } from '@orbit/shared/utils'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { revealFocusedControl } from '@/lib/focus-scroll'

interface HabitEmojiSelectorProps {
  proposed?: boolean
  selectedEmoji: string
  onSelect: (emoji: string) => void
}

export function HabitEmojiSelector({ proposed = false, selectedEmoji, onSelect }: Readonly<HabitEmojiSelectorProps>) {
  const t = useTranslations()
  const [pickerOpen, setPickerOpen] = useState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const [query, setQuery] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const searchedCategories = useMemo(() => filterHabitEmojiCategories(query), [query])
  const filteredCategories = useMemo(
    () => selectedCategoryId
      ? searchedCategories.filter((category) => category.id === selectedCategoryId)
      : searchedCategories,
    [searchedCategories, selectedCategoryId],
  )

  const hidePicker = useCallback(() => {
    setPickerOpen(false)
    setQuery('')
    setSelectedCategoryId(null)
  }, [])

  function handleSelectEmoji(emoji: string) {
    closeSheet(() => {
      hidePicker()
      onSelect(emoji)
    })
  }

  function handleSelectCategory(categoryId: string) {
    setSelectedCategoryId((current) => current === categoryId ? null : categoryId)
  }

  return (
    <>
      <ToolPill icon={selectedEmoji ? undefined : Smile} popup proposed={proposed} hint={proposed ? t('habits.form.proposedByAstra') : undefined} name={t('habits.form.emojiOpenPicker')} onPress={() => setPickerOpen(true)}>{selectedEmoji || t('habits.form.emoji')}</ToolPill>

      {pickerOpen ? <Sheet ref={sheetRef} open title={t('habits.form.emojiPickerTitle')} onClose={hidePicker} headerAccessory={selectedEmoji ? (
        <div className="flex items-center gap-2">
          <span className="grid size-11 place-items-center rounded-full bg-[var(--bg-well)] text-xl">{selectedEmoji}</span>
          <button type="button" className="habit-control-motion press-hit-layer group/remove grid size-[var(--touch-min)] place-items-center rounded-full text-[var(--fg-2)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96]" aria-label={t('habits.form.emojiRemove')} onClick={() => onSelect('')}>
            <Trash2 size={20} strokeWidth={2} aria-hidden="true" className="transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] group-enabled/remove:group-hover/remove:text-[var(--status-bad)]" />
          </button>
        </div>
      ) : undefined}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <input
              // react-doctor-disable-next-line no-autofocus -- emoji search field inside a user-invoked picker overlay; the user explicitly opened the picker to search, so focusing the search box on open is the intended interaction https://github.com/thomasluizon/orbit-ui-mobile/issues/243
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('habits.form.emojiSearchPlaceholder')}
              placeholder={t('habits.form.emojiSearchPlaceholder')}
              className="form-input orbit-field-hover min-w-0 flex-1"
            />
            {query ? (
              <button
                type="button"
                className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] shrink-0 place-items-center rounded-full text-[var(--fg-2)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--fg-1)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96]"
                aria-label={t('habits.form.emojiClearSearch')}
                onClick={() => setQuery('')}
              >
                <X size={20} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div data-focus-inset="" onFocusCapture={revealFocusedControl} className="flex gap-2 overflow-x-auto pb-1" aria-label={t('habits.form.emojiCategories')}>
            {HABIT_EMOJI_CATEGORIES.map((category) => {
              const selected = selectedCategoryId === category.id
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={selected}
                  className={`chip ${selected ? 'chip-active' : ''}`}
                  onClick={() => handleSelectCategory(category.id)}
                >
                  {t(category.labelKey)}
                </button>
              )
            })}
          </div>

          <div className="pr-1">
            {filteredCategories.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--fg-3)]">{t('habits.form.emojiPickerEmpty')}</p>
            ) : filteredCategories.map((category) => (
              <section key={category.id} id={`habit-emoji-${category.id}`} className="scroll-mt-3 pb-4">
                <h4
                  className="mb-2 text-[var(--fg-3)]"
                  style={{ fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 500 }}
                >
                  {t(category.labelKey)}
                </h4>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--touch-min),1fr))] gap-1" role="listbox" aria-label={t(category.labelKey)}>
                  {category.emojis.map((emoji) => {
                    const isSelected = selectedEmoji === emoji
                    return (
                      <button
                        key={`${category.id}-${emoji}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-label={`${t('habits.form.emoji')}: ${emoji}`}
                        className={`press-hit-layer orbit-selection-ring habit-control-motion grid place-items-center rounded-[12px] enabled:hover:bg-[var(--bg-hover)] text-[22px] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)] ${
                          isSelected
                            ? 'bg-[rgba(var(--primary-rgb),0.10)]'
                            : 'bg-[var(--bg-field)]'
                        }`}
                        style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN }}
                        onClick={() => handleSelectEmoji(emoji)}
                      >
                        {emoji}
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </Sheet> : null}
    </>
  )
}

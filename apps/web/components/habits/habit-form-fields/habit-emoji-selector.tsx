import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { ToolPill } from '@/components/kit/tool-pill'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useState, useMemo, useCallback, useId } from 'react'
import { X, Smile, Trash2 } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { HABIT_EMOJI_CATEGORIES, filterHabitEmojiCategories } from '@orbit/shared/utils'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { revealFocusedControl } from '@/lib/focus-scroll'

interface HabitEmojiSelectorProps {
  proposed?: boolean
  suggestionErrorId?: string
  onSuggest?: () => void
  canSuggest?: boolean
  isSuggesting?: boolean
  suggestionHint?: string
  suggestionError?: string
  selectedEmoji: string
  onSelect: (emoji: string) => void
  isDisabled?: boolean
  wellSize?: number | string
  quiet?: boolean
}

function EmojiSuggestionButton({ onSuggest, canSuggest, isSuggesting, isDisabled, suggestionHint, suggestionError, hintId, errorId }: Readonly<Pick<HabitEmojiSelectorProps, 'onSuggest' | 'canSuggest' | 'isSuggesting' | 'isDisabled' | 'suggestionHint' | 'suggestionError'> & { hintId: string; errorId?: string }>) {
  const t = useTranslations()
  return onSuggest ? (
    <PillButton
      iconOnly label={t('habits.form.suggestEmoji')}
      variant="ghost"
      borderless
      minimumHeight={TOUCH_TARGET_MIN}
      loading={isSuggesting}
      loadingFace="icon"
      focusableWhenLoading
      hint={isSuggesting ? t('habits.form.emojiSuggesting') : undefined}
      disabled={!isSuggesting && (!canSuggest || isDisabled)}
      descriptionId={[suggestionHint ? hintId : '', suggestionError ? errorId : ''].filter(Boolean).join(' ') || undefined}
      onClick={() => { if (canSuggest && !isDisabled && !isSuggesting) onSuggest() }}
    >
      <OrbitMascot size={20} reading={isSuggesting} />
    </PillButton>
  ) : null
}

function EmojiWell({ wellSize, proposed, selectedEmoji }: Readonly<Pick<HabitEmojiSelectorProps, 'wellSize' | 'proposed' | 'selectedEmoji'>>) {
  return (
    <span data-emoji-well="" data-proposed={proposed ? '' : undefined} aria-hidden="true" className="habit-control-motion grid place-items-center rounded-[var(--r-well)] bg-[var(--bg-well)] group-hover/emoji:bg-[var(--bg-hover)] group-active/emoji:bg-[var(--bg-hover)] group-disabled/emoji:bg-[var(--bg-well)]" style={{
      width: wellSize,
      height: wellSize,
      color: proposed ? 'var(--fg-3)' : undefined,
      outline: proposed ? '1px dashed var(--hairline-strong)' : undefined,
      outlineOffset: -1,
    }}>
      {selectedEmoji || <Smile size={20} strokeWidth={2} className="text-[var(--fg-3)]" aria-hidden="true" />}
    </span>
  )
}

function EmojiTrigger({ quiet, wellSize, proposed, selectedEmoji, isDisabled, expanded, describedBy, onOpen }: Readonly<Pick<HabitEmojiSelectorProps, 'wellSize' | 'proposed' | 'selectedEmoji'> & { quiet: boolean; isDisabled: boolean; expanded: boolean; describedBy?: string; onOpen: () => void }>) {
  const t = useTranslations()
  const open = () => { if (!isDisabled) onOpen() }
  if (quiet) return <ToolPill icon={selectedEmoji ? undefined : Smile} popup proposed={proposed} hint={proposed ? t('habits.form.proposedByAstra') : undefined} disabled={isDisabled} name={t('habits.form.emojiOpenPicker')} onPress={open}>{selectedEmoji || t('habits.form.emoji')}</ToolPill>
  const size = typeof wellSize === 'number' ? Math.max(wellSize, TOUCH_TARGET_MIN) : wellSize
  return (
    <button
      type="button"
      className="habit-control-motion press-hit-layer group/emoji grid shrink-0 cursor-pointer place-items-center border-0 motion-safe:enabled:active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--fg-1)] focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
      style={{ width: size, height: size, borderRadius: 'var(--r-well)', fontSize: wellSize === 76 ? 34 : 22 }}
      disabled={isDisabled}
      onClick={open}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label={t('habits.form.emojiOpenPicker')}
      aria-describedby={describedBy}
    >
      <EmojiWell wellSize={wellSize} proposed={proposed} selectedEmoji={selectedEmoji} />
    </button>
  )
}

export function HabitEmojiSelector({
  proposed = false,
  suggestionErrorId,
  onSuggest,
  canSuggest = false,
  isSuggesting = false,
  suggestionHint,
  suggestionError,
  selectedEmoji,
  onSelect,
  isDisabled = false,
  wellSize = TOUCH_TARGET_MIN,
  quiet = false,
}: Readonly<HabitEmojiSelectorProps>) {
  const t = useTranslations()
  const hintId = useId()
  const proposalId = useId()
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
    if (isDisabled) return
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
      <div className="flex max-w-full min-w-0 shrink-0 flex-col gap-2">
        <div className="flex items-center gap-3">
          <EmojiTrigger quiet={quiet} wellSize={wellSize} proposed={proposed} selectedEmoji={selectedEmoji} isDisabled={isDisabled} expanded={pickerOpen} describedBy={proposed ? proposalId : undefined} onOpen={() => setPickerOpen(true)} />
          <EmojiSuggestionButton onSuggest={onSuggest} canSuggest={canSuggest} isSuggesting={isSuggesting} isDisabled={isDisabled} suggestionHint={suggestionHint} suggestionError={suggestionError} hintId={hintId} errorId={suggestionErrorId} />
        </div>
        {proposed ? <span id={proposalId} hidden>{t('habits.form.proposedByAstra')}</span> : null}
        {onSuggest && suggestionHint ? <p id={hintId} hidden>{suggestionHint}</p> : null}
      </div>

      {pickerOpen ? <Sheet ref={sheetRef} open title={t('habits.form.emojiPickerTitle')} onClose={hidePicker} headerAccessory={selectedEmoji ? (
        <div className="flex items-center gap-2">
          <span className="grid size-11 place-items-center rounded-full bg-[var(--bg-well)] text-xl">{selectedEmoji}</span>
          <button type="button" disabled={isDisabled} className="habit-control-motion press-hit-layer group/remove grid size-[var(--touch-min)] place-items-center rounded-full text-[var(--fg-2)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45" aria-label={t('habits.form.emojiRemove')} onClick={() => onSelect('')}>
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
                        disabled={isDisabled}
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

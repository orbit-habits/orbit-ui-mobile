import { useSheetTokens } from '@/components/kit/paper'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { useHabitFormInteraction } from './habit-form-interaction'
import { PillButton } from '@/components/ui/pill-button'
import { ToolPill } from '@/components/kit/tool-pill'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { PressTonedView } from '@/components/motion/press-toned'
import { useState, useMemo, useCallback } from "react";
import { View, Text, } from "react-native";
import { Smile, Trash2, X } from "@/components/ui/icons";
import { useTranslation } from "react-i18next";
import {
  HABIT_EMOJI_CATEGORIES,
  filterHabitEmojiCategories,
} from "@orbit/shared/utils";
import { Sheet, useSheetHost } from '@/components/ui/sheet';
import { BottomSheetAppTextInput } from "@/components/ui/bottom-sheet-app-text-input";
import { type AppTokens, createStyles } from "./styles";

interface HabitEmojiSelectorProps {
  proposed?: boolean
  onSuggest?: () => void
  canSuggest?: boolean
  isSuggesting?: boolean
  suggestionHint?: string
  suggestionError?: string
  selectedEmoji: string;
  tokens: AppTokens;
  styles: ReturnType<typeof createStyles>;
  onSelect: (emoji: string) => void;
  isDisabled?: boolean;
  wellSize?: number;
  quiet?: boolean;
}

function EmojiSuggestionButton({ onSuggest, canSuggest, isSuggesting, isDisabled, suggestionHint, suggestionError }: Readonly<Pick<HabitEmojiSelectorProps, 'onSuggest' | 'canSuggest' | 'isSuggesting' | 'isDisabled' | 'suggestionHint' | 'suggestionError'>>) {
  const { disabled, guard } = useHabitFormInteraction()
  const { t } = useTranslation()
  return onSuggest ? (
    <PillButton
      variant="ghost"
      borderless
      iconOnly label={t('habits.form.suggestEmoji')}
      minimumHeight={TOUCH_TARGET_MIN}
      loading={isSuggesting}
      loadingFace="icon"
      focusableWhenLoading
      disabled={disabled || (!isSuggesting && (!canSuggest || isDisabled))}
      hint={[isSuggesting ? t('habits.form.emojiSuggesting') : suggestionHint, suggestionError].filter(Boolean).join(' ') || undefined}
      onClick={guard(() => { if (canSuggest && !isDisabled && !isSuggesting) onSuggest() })}
    >
      <OrbitMascot size={20} reading={isSuggesting} />
    </PillButton>
  ) : null
}

export function HabitEmojiSelector({
  proposed = false,
  onSuggest,
  canSuggest = false,
  isSuggesting = false,
  suggestionHint,
  suggestionError,
  selectedEmoji,
  tokens,
  styles,
  onSelect,
  isDisabled = false,
  wellSize = TOUCH_TARGET_MIN,
  quiet = false,
}: Readonly<HabitEmojiSelectorProps>) {
  const sheetTokens = useSheetTokens()
  const { disabled, guard, isDisabled: isFormDisabled } = useHabitFormInteraction()
  isDisabled = isDisabled || disabled
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);
  const { sheetRef, closeSheet } = useSheetHost();
  const [query, setQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const searchedCategories = useMemo(() => filterHabitEmojiCategories(query), [query]);
  const filteredCategories = useMemo(
    () => selectedCategoryId
      ? searchedCategories.filter((category) => category.id === selectedCategoryId)
      : searchedCategories,
    [searchedCategories, selectedCategoryId],
  );

  const hidePicker = useCallback(() => {
    setPickerOpen(false);
    setQuery("");
    setSelectedCategoryId(null);
  }, []);

  function handleSelectEmoji(emoji: string) {
    if (isDisabled) return;
    closeSheet(() => {
      hidePicker();
      onSelect(emoji);
    });
  }

  function handleSelectCategory(categoryId: string) {
    setSelectedCategoryId((current) => current === categoryId ? null : categoryId);
  }

  return (
    <>
      <View style={{ gap: 8, maxWidth: '100%', flexShrink: 0, width: Math.max(wellSize, TOUCH_TARGET_MIN) + (onSuggest ? TOUCH_TARGET_MIN + 12 : 0) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {quiet ? (
            <ToolPill icon={selectedEmoji ? undefined : Smile} proposed={proposed} hint={proposed ? t('habits.form.proposedByAstra') : undefined} disabled={isDisabled} name={t('habits.form.emojiOpenPicker')} onPress={() => setPickerOpen(true)}>{selectedEmoji || t('habits.form.emoji')}</ToolPill>
          ) : (
          <Pressable focusInset
            style={[
              styles.emojiWell,
              { width: Math.max(wellSize, TOUCH_TARGET_MIN), height: Math.max(wellSize, TOUCH_TARGET_MIN), borderRadius: 12, overflow: 'hidden', backgroundColor: 'transparent' },
              isDisabled ? { opacity: 0.45 } : null,
            ]}
            disabled={isDisabled}
            onPress={() => setPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t("habits.form.emojiOpenPicker")}
            accessibilityHint={proposed ? t('habits.form.proposedByAstra') : undefined}
            accessibilityState={{ disabled: isDisabled }}
          >
            {({ press }) => (
              <PressTonedView press={press} restStyle={{ backgroundColor: tokens.bgWell }} pressedStyle={{ backgroundColor: tokens.bgHover }} testID="habit-emoji-well" data-proposed={proposed || undefined} data-press-fill="" accessible={false} pointerEvents="none" style={{ width: wellSize, height: wellSize, borderRadius: 12, alignItems: 'center', justifyContent: 'center', ...(proposed ? { borderWidth: 1, borderStyle: 'dashed', borderColor: tokens.hairlineStrong } : {}) }}>
                {selectedEmoji ? (
                  <Text style={[styles.emojiWellText, proposed ? { color: tokens.fg3 } : null, wellSize === 76 ? { fontSize: 34 } : null]}>{selectedEmoji}</Text>
                ) : (
                  <Smile size={20} color={tokens.fg3} strokeWidth={2} />
                )}
              </PressTonedView>
            )}
          </Pressable>
          )}
          <EmojiSuggestionButton onSuggest={onSuggest} canSuggest={canSuggest} isSuggesting={isSuggesting} isDisabled={isDisabled} suggestionHint={suggestionHint} suggestionError={suggestionError} />
        </View>
      </View>

      {pickerOpen ? (<Sheet
        ref={sheetRef}
        open
        onClose={hidePicker}
        title={t("habits.form.emojiPickerTitle")}
        headerAccessory={selectedEmoji ? (
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
            <View style={{ alignItems: 'center', backgroundColor: sheetTokens.bgWell, borderRadius: 999, height: 44, justifyContent: 'center', width: 44 }}><Text style={{ fontSize: 20 }}>{selectedEmoji}</Text></View>
            <Pressable focusInset accessibilityRole="button" accessibilityLabel={t("habits.form.emojiRemove")} accessibilityState={{ disabled: isDisabled }} disabled={isDisabled} style={({ pressed }) => [{ alignItems: 'center', borderRadius: 999, overflow: 'hidden', height: TOUCH_TARGET_MIN, justifyContent: 'center', width: TOUCH_TARGET_MIN }, pressed ? { backgroundColor: sheetTokens.bgHover } : null, isDisabled ? { opacity: 0.45 } : null]} onPress={() => onSelect("")}>
              <Trash2 size={20} color={sheetTokens.fg2} strokeWidth={2} />
            </Pressable>
          </View>
        ) : undefined}
      >
        <View style={styles.emojiSheetContent}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <BottomSheetAppTextInput isChangeDisabled={isFormDisabled}
                value={query}
                editable={!isDisabled}
                accessibilityState={{ disabled: isDisabled }}
                onChangeText={guard(setQuery)}
                placeholder={t("habits.form.emojiSearchPlaceholder")}
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel={t("habits.form.emojiSearchPlaceholder")}
                style={{ flex: 1 }}
              />
              {query ? (
                <Pressable focusInset
                  accessibilityRole="button"
                  accessibilityLabel={t("habits.form.emojiClearSearch")}
                  style={({ pressed }) => [{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, borderRadius: 999, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: sheetTokens.bgHover }]}
                  onPress={() => setQuery('')}
                >
                  <X size={20} color={sheetTokens.fg2} strokeWidth={2} />
                </Pressable>
              ) : null}
            </View>

            <View
              style={styles.emojiCategoryTabs}
              accessibilityLabel={t("habits.form.emojiCategories")}
            >
              {HABIT_EMOJI_CATEGORIES.map((category) => {
                const selected = selectedCategoryId === category.id;
                return (
                  <Pressable disabled={isDisabled} focusInset selectionRingWidth={1}
                    key={category.id}
                    style={({ pressed }) => [
                      styles.emojiCategoryTab,
                      selected ? styles.emojiCategoryTabActive : null,
                      pressed ? { backgroundColor: sheetTokens.bgHover } : null,
                    ]}

                    onPress={() => handleSelectCategory(category.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t(category.labelKey)}
                    accessibilityState={{ selected }}
                  >
                    <Text numberOfLines={1} style={[styles.emojiCategoryTabText, selected ? styles.emojiCategoryTabTextActive : null]}>
                      {t(category.labelKey)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View>
              {filteredCategories.length === 0 ? (
                <Text style={styles.emojiEmptyText}>{t("habits.form.emojiPickerEmpty")}</Text>
              ) : filteredCategories.map((category) => (
                <View key={category.id} style={styles.emojiCategorySection}>
                  <Text style={styles.emojiCategoryTitle}>{t(category.labelKey)}</Text>
                  <View style={styles.emojiGrid} accessibilityRole="list" accessibilityLabel={t(category.labelKey)}>
                    {category.emojis.map((emoji) => {
                      const selected = selectedEmoji === emoji;
                      return (
                        <Pressable focusInset selectionRingWidth={2}
                          key={`${category.id}-${emoji}`}
                          style={({ pressed }) => [
                            styles.emojiOption,
                            selected ? styles.emojiOptionSelected : null,
                            pressed ? { backgroundColor: sheetTokens.bgHover } : null,
                          ]}
                          disabled={isDisabled}
                          onPress={() => handleSelectEmoji(emoji)}
                          accessibilityRole="button"
                          accessibilityState={{
                            selected,
                            ...(isDisabled ? { disabled: true } : {}),
                          }}
                          accessibilityLabel={`${t("habits.form.emoji")}: ${emoji}`}
                        >
                          <Text style={[styles.emojiOptionText, { color: sheetTokens.fg1 }]}>{emoji}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
        </View>
      </Sheet>) : null}
    </>
  );
}

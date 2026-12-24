import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { StyleSheet } from "react-native";
import { createTokensV2, radius, tintFromPrimary } from "@/lib/theme";

export type AppTokens = ReturnType<typeof createTokensV2>;

function fgTint(tokens: AppTokens, alpha: number): string {
  const normalized = tokens.fg1.replace("#", "");
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function createSectionStyles(tokens: AppTokens) {
  return StyleSheet.create({
    container: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.hairline,
      padding: SPACING.s16,
      backgroundColor: tokens.bgField,
      gap: 12,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    headerLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    headerLabel: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg1,
    },
    body: {
      gap: 12,
    },
    chipsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      paddingBottom: SPACING.s8,
    },
    chip: {
      maxWidth: '100%',
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: 12,
      backgroundColor: tintFromPrimary(tokens, 0.12),
    },
    chipText: {
      flexShrink: 1,
      fontFamily: "Geist_500Medium",
      fontSize: 12,
      color: tokens.fg1,
    },
    hintText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
    },
    addButton: {
      minHeight: TOUCH_TARGET_MIN,
      minWidth: TOUCH_TARGET_MIN,
      overflow: "hidden",
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 8,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: radius.full,
      backgroundColor: tokens.bgElev,
      borderWidth: 1,
      borderColor: tokens.hairline,
    },
    addButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
    },
    dropdown: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.hairline,
      backgroundColor: tokens.bgSheet,
      padding: SPACING.s4,
      marginTop: SPACING.s8,
    },
    dropdownItem: {
      justifyContent: "center",
      minHeight: TOUCH_TARGET_MIN,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s12,
      borderRadius: 12,
      overflow: "hidden",
    },
    dropdownItemText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg1,
    },
    dropdownItemTextAccent: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg1,
    },
    customRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "flex-end",
      gap: 8,
      paddingHorizontal: SPACING.s8,
      paddingVertical: SPACING.s8,
    },
    customInput: {
      width: 72,
      backgroundColor: tokens.bgField,
      color: tokens.fg1,
      borderRadius: 12,
      paddingVertical: SPACING.s8,
      paddingHorizontal: SPACING.s12,
      fontFamily: "Geist_400Regular",
      fontSize: 14,
    },
    customAddButton: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      borderRadius: radius.full,
      overflow: "hidden",
      backgroundColor: tokens.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    limitText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
    },
    formBody: {
      gap: 12,
    },
    whenRow: {
      flexDirection: "row",
      gap: 8,
    },
    whenButton: {
      minHeight: TOUCH_TARGET_MIN,
      minWidth: TOUCH_TARGET_MIN,
      justifyContent: "center",
      flex: 1,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: radius.full,
      overflow: "hidden",
      backgroundColor: tokens.bgField,
      alignItems: "center",
    },
    whenButtonActive: {
      backgroundColor: tintFromPrimary(tokens, 0.12),
    },
    whenButtonPressed: {
      backgroundColor: tokens.bgHover,
    },
    whenButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg3,
    },
    whenButtonTextPressed: {
      color: tokens.fg2,
    },
    whenButtonTextActive: {
      color: tokens.fg1,
    },
    timeRow: {
      gap: 8,
    },
    timeControls: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "flex-end" },
    timeAddButton: {
      minHeight: TOUCH_TARGET_MIN,
      minWidth: TOUCH_TARGET_MIN,
      justifyContent: "center",
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: radius.full,
      backgroundColor: tokens.primary,
    },
    timeAddButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fgOnPrimary,
    },
    timeCancelButton: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      alignItems: "center",
      justifyContent: "center",
    },
    slipDescription: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
      marginLeft: SPACING.s32,
    },
    disabledSwitch: {
      width: 48,
      height: 28,
      borderRadius: radius.full,
      backgroundColor: tokens.bgElev2,
      opacity: 0.5,
      justifyContent: "center",
      paddingHorizontal: SPACING.s4,
    },
    disabledThumb: {
      width: 22,
      height: 22,
      borderRadius: radius.full,
      backgroundColor: tokens.fgOnPrimary,
    },
  });
}

export function createStyles(tokens: AppTokens) {
  return StyleSheet.create({
    container: {
      gap: 24,
    },
    fieldGroup: {
      gap: 8,
    },
    label: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
    },
    textarea: {
      minHeight: 84,
      textAlignVertical: "top",
    },
    fieldError: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.statusBadText,
      marginTop: SPACING.s4,
    },
    hintText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
    },
    flexibleHint: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
    },
    titleRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 12,
    },
    titleInputWrap: {
      flex: 1,
      minWidth: 0,
    },
    titleInputWithTrailing: {
      paddingRight: SPACING.s48,
    },
    titleTrailing: {
      position: "absolute",
      right: 8,
      top: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    aiSparkButton: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tintFromPrimary(tokens, 0.1),
      borderWidth: 1,
      borderColor: tintFromPrimary(tokens, 0.22),
    },
    emojiField: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
    },
    emojiWell: {
      width: 56,
      height: 56,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.bgWell,
    },
    emojiWellText: {
      fontSize: 22,
      lineHeight: 32,
    },
    emojiSheetContent: {
      paddingHorizontal: SPACING.s24,
      paddingBottom: SPACING.s24,
      gap: 12,
    },
    emojiRemoveButton: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 4,
      backgroundColor: tokens.bgField,
      borderWidth: 1,
      borderColor: tokens.hairline,
      borderRadius: radius.full,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
    },
    emojiRemoveButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
    },
    emojiCategoryTabs: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      paddingVertical: SPACING.s0,
    },
    emojiCategoryTab: {
      minWidth: TOUCH_TARGET_MIN,
      minHeight: TOUCH_TARGET_MIN,
      justifyContent: "center",
      overflow: "hidden",
      backgroundColor: tokens.bgField,
      borderRadius: radius.full,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
    },
    emojiCategoryTabActive: {
      backgroundColor: tintFromPrimary(tokens, 0.12),
    },
    emojiCategoryTabText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
    },
    emojiCategoryTabTextActive: {
      color: tokens.fg1,
    },
    emojiCategorySection: {
      paddingBottom: SPACING.s16,
      gap: 8,
    },
    emojiCategoryTitle: {
      fontFamily: "Geist_500Medium",
      fontSize: 12,
      color: tokens.fg3,
    },
    emojiEmptyText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
      textAlign: "center",
      paddingVertical: SPACING.s32,
    },
    emojiGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    emojiOption: {
      overflow: "hidden",
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.bgField,
    },
    emojiOptionSelected: {
      backgroundColor: tintFromPrimary(tokens, 0.1),
    },
    emojiOptionText: {
      fontSize: 22,
      lineHeight: 25,
    },
    frequencyCarouselRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    frequencyScroll: {
      flex: 1,
    },
    frequencySlide: {
      paddingHorizontal: SPACING.s4,
    },
    frequencyCardCarousel: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderRadius: 18,
      paddingVertical: SPACING.s12,
      paddingHorizontal: SPACING.s16,
      backgroundColor: tintFromPrimary(tokens, 0.1),
      borderWidth: 1.5,
      borderColor: tokens.primary,
    },
    frequencyArrow: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.bgElev,
      borderWidth: 1,
      borderColor: tokens.hairline,
    },
    frequencyArrowDisabled: {
      opacity: 0.3,
    },
    frequencyDots: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 4,
      paddingTop: SPACING.s8,
    },
    frequencyDot: {
      width: 6,
      height: 6,
      borderRadius: radius.full,
      backgroundColor: tokens.hairlineStrong,
    },
    frequencyDotActive: {
      width: 18,
      backgroundColor: tokens.primary,
    },
    frequencyCardIconWell: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: fgTint(tokens, 0.06),
      flexShrink: 0,
    },
    frequencyCardTexts: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    frequencyCardTitle: {
      fontFamily: "Geist_500Medium",
      fontSize: 16,
      color: tokens.fg1,
    },
    frequencyCardDesc: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      color: tokens.fg3,
      lineHeight: 19.6,
    },
    frequencyCardExample: {
      fontFamily: "Geist_400Regular",
      fontSize: 12,
      color: tokens.fg3,
      lineHeight: 17,
    },
    frequencyRow: {
      flexDirection: "row",
      gap: 12,
    },
    frequencyField: {
      flex: 1,
      gap: 8,
    },
    daysRow: {
      flexDirection: "row",
      gap: 8,
    },
    dayButton: {
      flex: 1,
      height: 42,
      borderRadius: 12,
      backgroundColor: tokens.bgField,
      alignItems: "center",
      justifyContent: "center",
    },
    dayButtonActive: {
      backgroundColor: tokens.primary,
    },
    dayButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg3,
    },
    dayButtonTextActive: {
      color: tokens.fgOnPrimary,
    },
    dueDateRow: {
      flexDirection: "row",
      gap: 12,
    },
    endDateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    endDatePicker: {
      flex: 1,
    },
    removeEndDateButton: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      borderRadius: radius.full,
      alignItems: "center",
      justifyContent: "center",
    },
    tagsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    newTagButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: radius.full,
      backgroundColor: tokens.bgElev,
      borderWidth: 1,
      borderColor: tokens.hairline,
    },
    newTagButtonText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
    },
    aiChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: SPACING.s12,
      paddingVertical: SPACING.s8,
      borderRadius: radius.full,
      backgroundColor: tintFromPrimary(tokens, 0.1),
      borderWidth: 1,
      borderColor: tintFromPrimary(tokens, 0.28),
    },
    aiChipText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg1,
    },
    tagEditSection: {
      gap: 12,
    },
    colorPicker: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 4,
    },
    colorCell: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      alignItems: "center",
      justifyContent: "center",
    },
    colorDot: {
      width: 20,
      height: 20,
      borderRadius: 10,
    },
    colorDotSelected: {
      borderWidth: 2,
      borderColor: tokens.primary,
    },
    tagEditor: {
      gap: 8,
    },
    tagEditorError: {
      marginTop: SPACING.s0,
    },
    tagFormRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    tagFormCancel: {
      borderRadius: radius.full,
      overflow: "hidden",
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      alignItems: "center",
      justifyContent: "center",
    },
    moreOptionsButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: TOUCH_TARGET_MIN,
      paddingVertical: SPACING.s12,
    },
    moreOptionsLabel: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg2,
      flex: 1,
    },
    moreOptionsBadge: {
      fontFamily: "Geist_400Regular",
      fontSize: 12,
      fontVariant: ["tabular-nums"],
      letterSpacing: 0.24,
      color: tokens.fg2,
    },
    advancedSection: {
      gap: 24,
    },
    segmentGroup: {
      flexDirection: "row",
      gap: 4,
      padding: SPACING.s4,
      borderRadius: 14,
      backgroundColor: tokens.bgField,
      borderWidth: 1,
      borderColor: tokens.hairline,
    },
    segment: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      height: 42,
      borderRadius: 10,
    },
    segmentActive: {
      backgroundColor: tintFromPrimary(tokens, 0.14),
    },
    segmentText: {
      fontFamily: "Geist_500Medium",
      fontSize: 14,
      color: tokens.fg3,
    },
    segmentTextActive: {
      color: tokens.fg1,
    },
  });
}

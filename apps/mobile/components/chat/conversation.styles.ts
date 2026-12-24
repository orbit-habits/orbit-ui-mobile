import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { StyleSheet } from "react-native";
import { createTokensV2 } from "@/lib/theme";

export type Tokens = ReturnType<typeof createTokensV2>;

export function createStyles(tokens: Tokens) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    content: {
      flex: 1,
    },
    headerClose: {
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      borderRadius: 999,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
    },
    emptyState: {
      flex: 1,
    },
    emptyContent: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 24,
      paddingHorizontal: SPACING.s16,
      paddingVertical: SPACING.s16,
    },
    aiDisclaimer: {
      fontFamily: 'Geist_400Regular',
      fontSize: 13,
      lineHeight: 18,
      color: tokens.fg3,
    },
    messageList: {
      padding: SPACING.s16,
      gap: 16,
    },
    messageTurn: {
      gap: 8,
    },
    messageContent: {
      minWidth: 0,
      gap: 16,
    },
  });
}

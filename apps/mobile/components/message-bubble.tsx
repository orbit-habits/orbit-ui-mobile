import { ConversationImage } from '@/components/chat/conversation-image'
import { ConversationReveal } from '@/components/chat/conversation-motion'
import { useState, useMemo } from "react";
// react-doctor-disable-next-line rn-prefer-expo-image -- expo-image is not a project dependency; the only <Image> is a transient chat-attachment preview (a per-message URI) where expo-image's disk cache brings no benefit, and adding a native image library is out of scope for a React Doctor burn-down (SDK 57 native-ABI/rebuild risk). https://github.com/orbit-habits/orbit-ui-mobile/issues/243
import { View, Text, Image, StyleSheet } from "react-native";
import { useChatNavigation } from "@/hooks/use-chat-navigation";
import { ArrowUpRight } from "@/components/ui/icons";
import { SPACING, TOUCH_TARGET_MIN } from "@orbit/shared/theme";
import { useTranslation } from "react-i18next";
import type { MessageBubbleProps } from "@orbit/shared/chat";
import { getMessageBubbleView, getMessageBubbleOperations, isLongRequest, requestLines, REQUEST_LINES } from '@orbit/shared/chat'

import { useChatStore } from '@/stores/chat-store'
import { ActionChips } from "@/components/chat/action-chips";
import { BreakdownSuggestion } from "@/components/chat/breakdown-suggestion";
import { ClarificationCard } from "@/components/chat/clarification-card";
import { PendingOperationCard } from "@/components/chat/pending-operation-card";
import { OperationOutcomes } from "@/components/chat/operation-outcomes";
import { ChatBlock } from "@/components/chat/block-registry";
import { Markdown } from "@/components/ui/markdown";
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from "@/lib/use-app-theme";
import { MotionPressable } from '@/components/ui/motion-pressable'
import { Press } from '@/components/kit/press'
import { useScreen } from '@/components/kit/use-screen'

const REQUEST_LETTER = 8.2
const BUBBLE_SHARE = 0.85
const BUBBLE_INSET = 16

function PersonRequest({ text, styles }: Readonly<{ text: string; styles: ReturnType<typeof createStyles> }>) {
  const { t } = useTranslation()
  const { width, margin, fontScale } = useScreen()
  const [open, setOpen] = useState(false)
  if (!text.trim()) return null
  const line = (width - margin * 2) * BUBBLE_SHARE - BUBBLE_INSET * 2
  const closes = isLongRequest(text) && requestLines(text, line / (REQUEST_LETTER * fontScale)) > REQUEST_LINES
  return <>
    <View testID="person-bubble" style={styles.meBubble}><Text selectable={open || !closes} numberOfLines={open || !closes ? undefined : REQUEST_LINES} style={styles.me}>{text}</Text></View>
    {closes ? <Press accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.requestToggle}><Text style={styles.requestToggleWord}>{t(open ? 'chat.request.showLess' : 'chat.request.showAll')}</Text></Press> : null}
  </>
}

function MessageProse({ message, sourceText, styles, showImage }: Readonly<{
  message: MessageBubbleProps['message'];
  sourceText: string;
  showImage: boolean;
  styles: ReturnType<typeof createStyles>;
}>) {
  const { t } = useTranslation();
  const isUser = message.role === "user";
  return (
    <View
      testID="message-prose"
      style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}
    >
      {showImage && message.storedImage ? <ConversationImage {...message.storedImage} style={styles.imageAttachment} /> : showImage && message.imageUrl && (
        <Image
          source={{ uri: message.imageUrl }}
          accessibilityLabel={t("chat.attachmentPreview")}
          style={styles.imageAttachment}
          resizeMode="cover"
          resizeMethod="resize"
        />
      )}

      {isUser ? <PersonRequest text={sourceText} styles={styles} /> : <Markdown tone="thread" copyableBlocks>
        {sourceText}
      </Markdown>}
    </View>
  );
}

export function MessageBubble(props: Readonly<MessageBubbleProps>) {
  const { message, blockAnswerInteraction, animateEntry, onBreakdownConfirmed, onActionChipClick } = props
  const { t } = useTranslation();
  const navigate = useChatNavigation();
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  );
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const { isUser, parts, showUnreadableReply, showOperationUpdate, relatedSurfaces, nonSuggestionActions, suggestions, outcomes } = getMessageBubbleView(props)
  const operations = getMessageBubbleOperations(props, useChatStore.getState().transitionMessage)
  const operationOffset = parts.length
  const operationCount = suggestions.length + operations.clarifications.length + operations.pendingOperations.length + (outcomes.length > 0 ? 1 : 0)
  const [mountedStreaming] = useState(props.isStreaming === true)
  const animateProse = animateEntry && (props.isStreaming === true || !mountedStreaming)

  const senderLabel = isUser ? t("chat.senderYou") : t("chat.senderOrbit");
  const containerStyle = [
    styles.container,
    isUser ? styles.userContainer : styles.aiContainer,
  ];

  const operationContent = <>
        {!isUser && nonSuggestionActions.length > 0 && (
          <ActionChips actions={nonSuggestionActions} onChipClick={onActionChipClick} />
        )}

        {!isUser && suggestions.length > 0 && (
          <View style={styles.breakdownContainer}>
            {suggestions.map(({ key, ...suggestion }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + index}><BreakdownSuggestion {...suggestion}
              onConfirmed={() => onBreakdownConfirmed?.()} /></ConversationReveal>)}
          </View>
        )}

        {!isUser && operations.clarifications.length > 0 && (
          <View style={styles.breakdownContainer}>
            {operations.clarifications.map(({ key, ...clarification }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + suggestions.length + index}><ClarificationCard {...clarification} /></ConversationReveal>)}
          </View>
        )}

        {!isUser && operations.pendingOperations.length > 0 && (
          <View style={styles.operationStack}>
            {operations.pendingOperations.map(({ key, ...operation }, index) => <ConversationReveal key={key} animate={animateEntry} index={operationOffset + suggestions.length + operations.clarifications.length + index}><PendingOperationCard {...operation} onSendMessage={props.onSendMessage} interaction={blockAnswerInteraction} /></ConversationReveal>)}
          </View>
        )}

        {!isUser && outcomes.length > 0 ? (
          <View style={styles.operationStack}>
            <ConversationReveal animate={animateEntry} index={operationOffset + operationCount - 1} style={styles.operationStack}><OperationOutcomes outcomes={outcomes} /></ConversationReveal>
          </View>
        ) : null}
  </>

  const bubbleContent = (
    <>
      <View
        style={isUser ? styles.bubbleColumnUser : styles.bubbleColumnAI}
      >
        {showOperationUpdate ? <Text style={{ fontSize: 14, color: tokens.fg2 }}>{t('chat.operationUpdated')}</Text> : null}
        {showUnreadableReply ? <Text style={{ fontSize: 14, color: tokens.fg2 }}>{t('chat.unreadableReply')}</Text> : null}
        {parts.map(part => {
          if (part.type === 'block') return <ConversationReveal key={part.key} animate={animateEntry} index={part.key}><ChatBlock part={part.part} message={message} savedAnswers={message.blockAnswers} interaction={blockAnswerInteraction} onSendMessage={props.onSendMessage} expired={part.expired} onActionChipClick={onActionChipClick} /></ConversationReveal>
          const prose = <MessageProse key={part.key} message={message}
            sourceText={part.text}
            styles={styles} showImage={part.showImage} />;
          return isUser ? prose : <ConversationReveal key={part.key} animate={animateProse} index={part.key}>{prose}</ConversationReveal>;
        })}

        {operationContent}

        {!isUser && relatedSurfaces.length > 0 ? (
          <View style={styles.relatedContainer} accessibilityLabel={t("chat.related.title")}>
            <View style={styles.relatedChips}>
              {relatedSurfaces.map((surface) => (
                <MotionPressable
                  key={surface.id}
                  accessibilityRole="button"
                  accessibilityLabel={t(surface.labelKey)}
                  onPress={() => navigate(surface.mobileRoute)}
                  style={({ pressed }) => [
                    styles.relatedChip,
                    pressed ? { backgroundColor: tokens.bgHover } : null,
                  ]}
                >
                  <Text style={styles.relatedChipText}>{t(surface.labelKey)}</Text>
                  <ArrowUpRight size={16} color={tokens.primaryText} strokeWidth={2} />
                </MotionPressable>
              ))}
            </View>
          </View>
        ) : null}

      </View>
    </>
  );

  return (
    <ConversationReveal animate={isUser && animateEntry} style={containerStyle} accessibilityLabel={senderLabel}>
      {bubbleContent}
    </ConversationReveal>
  );
}

type AppTokens = ReturnType<typeof createTokensV2>;

function createStyles(tokens: AppTokens) {
  return StyleSheet.create({
    container: {
      flexDirection: "row",
    },
    userContainer: {
      justifyContent: "flex-end",
    },
    aiContainer: {
      justifyContent: "flex-start",
    },

    bubbleColumnUser: {
      flex: 1,
      minWidth: 0,
      flexDirection: "column",
      alignItems: "stretch",
    },
    bubbleColumnAI: {
      flex: 1,
      minWidth: 0,
      flexDirection: "column",
      gap: 16,
    },

    bubble: {
      maxWidth: "100%",
      minWidth: 0,
      flexShrink: 1,
    },
    userBubble: { alignItems: 'flex-end' },
    meBubble: { maxWidth: `${BUBBLE_SHARE * 100}%`, paddingVertical: 12, paddingHorizontal: BUBBLE_INSET, borderRadius: 22, borderBottomRightRadius: 6, backgroundColor: tokens.bgElev2 },
    me: { fontFamily: 'Geist_400Regular', fontSize: 17, lineHeight: 24, color: tokens.fg1 },
    requestToggle: { minHeight: TOUCH_TARGET_MIN, justifyContent: 'center' },
    requestToggleWord: { fontFamily: 'Geist_500Medium', fontSize: 15, color: tokens.fg3 },
    aiBubble: {
      maxWidth: "100%",
    },

    imageAttachment: {
      width: 200,
      maxWidth: "100%",
      height: 160,
      borderRadius: 14,
      marginBottom: SPACING.s8,
    },
    relatedContainer: {
      width: "100%",
    },
    relatedChips: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    relatedChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minHeight: TOUCH_TARGET_MIN,
      alignSelf: "flex-start",
      borderRadius: 12,
      overflow: "hidden",
    },
    relatedChipText: {
      fontFamily: 'Geist_500Medium',
      fontSize: 15,
      color: tokens.primaryText,
    },

    breakdownContainer: {
      gap: 16,
      width: "100%",
    },
    operationStack: {
      gap: 16,
      width: "100%",
    },
  });
}

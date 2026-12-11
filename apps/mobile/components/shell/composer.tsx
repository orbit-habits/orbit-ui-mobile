import { ConversationComposerMotion } from './conversation-composer-motion'
import Reanimated from 'react-native-reanimated'
import { useConversationLayout } from '@/components/chat/conversation-motion'
import { useTranslation } from 'react-i18next'
import { INTERACTION_FILL_CLEARANCE, SPACING } from '@orbit/shared/theme'
import { TypedTextInput } from '@/components/ui/typed-text-input'
import { ShellSideInsetsContext, useShellContentStyle } from './shell-side-insets'
import { VoiceWaveform } from './voice-waveform'
import { PersonalText } from '@/components/ui/personal-text'
import {
  type ComposerAttachWords,
  type ComposerAttachment,
  type ComposerProps,
  type ComposerVoiceWords,
} from '@orbit/shared/contracts/composer'
import { subscribeComposerRecordingTime } from '@orbit/shared/hooks'
import { isComposerEditable, buildComposerPrimaryControl, buildComposerControls, selectComposerAction, submitComposerFromKeyboard, COMPOSER_CHIP_GAP, COMPOSER_CHIP_PEEK, resolveComposerStripLayout } from '@orbit/shared/chat'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Animated, findNodeHandle, ScrollView, StyleSheet, Text, type TextInput, type LayoutChangeEvent, View, useWindowDimensions } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { captureError } from '@/lib/sentry'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'
import { registerComposerInput } from '@/lib/composer-focus'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { ArrowUp, Clipboard as ClipboardIcon, FileText, Image, Mic, Plus, RefreshCw, Square, X } from '@/components/ui/icons'
import { ThemedIconButton } from '@/components/ui/icon-button'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { mobileMotion, toAnimatedEasing, usePrefersReducedMotion } from '@/lib/motion'
import * as Menu from '@/components/ui/dropdown-menu'
import { Sheet } from '@/components/ui/sheet'
import { MotionPressable } from '@/components/ui/motion-pressable'

function AttachmentIcon({ kind, color }: Readonly<Pick<ComposerAttachment, 'kind'> & { color: string }>) {
  return kind === 'image' ? (
    <Image size={20} strokeWidth={2} color={color} />
  ) : (
    <FileText size={20} strokeWidth={2} color={color} />
  )
}

function AttachmentTray({
  attachments,
  words,
  onRemove,
  tokens,
}: Readonly<{
  attachments: readonly ComposerAttachment[]
  words: ComposerAttachWords
  onRemove: (id: string) => void
  tokens: AppTokensV2
}>) {
  const [selectedName, setSelectedName] = useState<string | null>(null)
  return <>
    <View accessible={false} testID="composer-attachment-tray" style={styles.tray}>
      {attachments.map((attachment) => (
        <View
          key={attachment.id}
          testID={`composer-attachment-${attachment.kind}`}
          style={[styles.attachmentRow, { backgroundColor: tokens.bgWell, borderColor: tokens.hairline }]}
        >
          <AttachmentIcon kind={attachment.kind} color={tokens.fg2} />
          <InsetFocusPressable accessibilityRole="button" accessibilityLabel={attachment.name} onPress={() => setSelectedName(attachment.name)}
            style={({ pressed }) => [styles.attachmentNameControl, pressed ? { backgroundColor: tokens.bgHover } : null]}>
            <PersonalText style={[styles.attachmentName, { color: tokens.fg2 }]}>{attachment.name}</PersonalText>
          </InsetFocusPressable>
          <InsetFocusPressable
            accessibilityRole="button"
            accessibilityLabel={words.remove(attachment.name)}
            onPress={() => onRemove(attachment.id)}
            style={({ pressed }) => [
              styles.iconButton,
              pressed ? { backgroundColor: tokens.bgHover } : null,
            ]}
          >
            <X size={20} strokeWidth={2} color={tokens.fg3} />
          </InsetFocusPressable>
        </View>
      ))}
    </View>
    {selectedName ? <Sheet title={words.trayLabel} onClose={() => setSelectedName(null)}>
      <PersonalText expanded style={[styles.fullAttachmentName, { color: tokens.fg1 }]}>{selectedName}</PersonalText>
    </Sheet> : null}
  </>
}

function SuggestionStrip({
  suggestions,
  label,
  tokens,
  focusTarget,
}: Readonly<Pick<ComposerProps, 'suggestions'> & { label: string; tokens: AppTokensV2; focusTarget: React.RefObject<TextInput | null> }>) {
  const { fontScale } = useWindowDimensions()
  const [availableWidth, setAvailableWidth] = useState(0)
  const [measurements, setMeasurements] = useState<Record<string, number>>({})
  const widths = suggestions.map(suggestion => measurements[suggestion.id] ?? 0)
  const layout = resolveComposerStripLayout(availableWidth, widths)
  const maxWidth = availableWidth > 0 ? availableWidth - COMPOSER_CHIP_GAP - COMPOSER_CHIP_PEEK : undefined
  return (
    <View style={styles.suggestionStrip} testID="composer-suggestions-layout" onLayout={event => setAvailableWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        accessibilityLabel={label}
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={[styles.suggestions, { gap: layout.gap, paddingStart: layout.paddingStart }]}
      >
        {suggestions.map(suggestion => (
          <MotionPressable
            focusInset
            key={suggestion.id}
            accessibilityRole="button"
            accessibilityLabel={suggestion.label}
            onPress={() => {
              if (focusTarget.current) AccessibilityInfo.sendAccessibilityEvent(focusTarget.current, 'focus')
              suggestion.onSelect()
            }}
            style={({ pressed }) => [
              styles.suggestion,
              { maxWidth,
                backgroundColor: pressed ? tokens.bgHover : tokens.bgWell, borderColor: tokens.hairline },
            ]}
          >
            <View
              testID="composer-suggestion-content"
              onLayout={event => {
                const width = event.nativeEvent.layout.width + 2 * (styles.suggestion.paddingHorizontal + styles.suggestion.borderWidth)
                setMeasurements(previous => previous[suggestion.id] === width ? previous : { ...previous, [suggestion.id]: width })
              }}
              style={styles.suggestionContent}
            >
              {suggestion.icon ? <View style={[styles.suggestionIcon, { height: 20 * fontScale }]}>{suggestion.icon}</View> : null}
              <View style={[styles.suggestionIcon, { height: 20 * fontScale }]}><OrbitMascot size={16} /></View><Text style={[styles.suggestionText, { color: tokens.fg2 }]}>{suggestion.label}</Text>
            </View>
          </MotionPressable>
        ))}
      </ScrollView>
    </View>
  )
}

function RecordingTimer({ color }: Readonly<{ color: string }>) {
  const [elapsed, setElapsed] = useState('00:00')
  useEffect(() => subscribeComposerRecordingTime(setElapsed), [])
  return <Text accessibilityLiveRegion="none" style={[styles.recordingTime, { color }]}>{elapsed}</Text>
}

function VoiceStatus({
  state,
  words,
  tokens,
}: Readonly<{
  state: 'recording' | 'transcribing'
  words: ComposerVoiceWords
  tokens: AppTokensV2
}>) {
  const recording = state === 'recording'
  return (
    <View testID="composer-voice-row" accessibilityLabel={recording ? words.recording : words.transcribing} style={[styles.voiceStatus, recording && styles.voiceRecording]}>
      {recording ? <><VoiceWaveform color={tokens.fg2} /><RecordingTimer color={tokens.fg2} /></> : <Text testID="composer-voice-word" style={[styles.voiceWord, { color: tokens.fg2 }]}>{words.transcribing}</Text>}
    </View>
  )
}

function AllowanceStatus({ props, tokens, focusTarget }: Readonly<{ props: ComposerProps; tokens: AppTokensV2; focusTarget: React.RefObject<TextInput | null> }>) {
  const atLimit = props.state === 'atLimit'
  const withSuggestions = props.state === 'idle' && props.suggestions.length > 0
  return <View testID="composer-status-slot" style={[styles.limitStatus, styles.allowanceSlot]}>
    <View accessible={false} accessibilityElementsHidden={!atLimit}
      importantForAccessibility={atLimit ? 'auto' : 'no-hide-descendants'}
      style={[styles.limitStatus, !atLimit && styles.allowancePreview]}>
      <Text testID="composer-allowance-reason" style={[styles.limitReason, { color: tokens.fg2 }]}>
        {atLimit ? props.limitReason : props.allowanceReason}
      </Text>
      <Text testID="composer-renewal" style={[styles.allowanceText, { color: tokens.fg2 }]}>{props.renewalHint}</Text>
    </View>
    {!atLimit ? <View style={[styles.limitStatus, styles.allowanceUsage]}>
      {withSuggestions ? <SuggestionStrip suggestions={props.suggestions} label={props.words.suggestionsLabel} tokens={tokens} focusTarget={focusTarget} /> : null}
      {props.usageMessage ? <Text testID="composer-usage" style={[styles.usage, { color: tokens.fg3 }]}>{props.usageMessage}</Text> : null}
      {!withSuggestions ? <Text style={[styles.allowanceText, { color: tokens.fg2 }]}>{props.renewalHint}</Text> : null}
    </View> : null}
    {atLimit ? props.limitRecovery : null}
  </View>
}

function ComposerStatus({ props, tokens, focusTarget }: Readonly<{ props: ComposerProps; tokens: AppTokensV2; focusTarget: React.RefObject<TextInput | null> }>) {
  if (props.state === 'atLimit' || props.state === 'offline') {
    return (
      <View style={styles.limitStatus}>
        <Text style={[styles.limitReason, { color: tokens.fg2 }]}>{props.limitReason}</Text>
        {props.limitRecovery}
      </View>
    )
  }
  if (props.state === 'recording' || props.state === 'transcribing') {
    return props.words.offlineReason ? <Text accessibilityLiveRegion="polite" style={[styles.limitReason, { color: tokens.fg2 }]}>{props.words.offlineReason}</Text> : null
  }
  if (props.state === 'sending' || props.suggestions.length === 0) return null
  return (
    <SuggestionStrip
      suggestions={props.suggestions}
      label={props.words.suggestionsLabel}
      tokens={tokens}
      focusTarget={focusTarget}
    />
  )
}

function useVoiceAnnouncement(props: ComposerProps) {
  const covered = useUIStore(state => state.astraConversationOpen) && Boolean(props.onOpenConversation)
  const word = props.state === 'recording' || props.state === 'transcribing' ? props.voiceWords[props.state] : null
  const announced = useRef(word)
  useEffect(() => {
    if (announced.current === word) return
    announced.current = word
    if (word && !covered) AccessibilityInfo.announceForAccessibility(word)
  }, [word, covered])
}

type MobileComposerProps = ComposerProps & {
  inputSelection?: { start: number; end: number }
  autoFocus?: boolean
  onInputFocus?: () => void
  onInputBlur?: () => void
}

function composerFieldStyle(tokens: AppTokensV2, focused: boolean, disabled: boolean) {
  const showFocusBorder = focused && !disabled
  return {
    borderColor: showFocusBorder ? tokens.primary : tokens.borderControl,
    borderWidth: showFocusBorder ? 2 : 1,
  }
}

function composerActionStyle(tokens: AppTokensV2, recording: boolean, disabled: boolean, pressed: boolean) {
  return [styles.iconButton,
    recording ? { backgroundColor: pressed ? tokens.primaryPressed : tokens.primary } : null,
    pressed && !recording ? { backgroundColor: tokens.bgHover } : null,
    disabled ? styles.disabled : null,
  ]
}

function ComposerControls({ props, tokens, onPaste, onClear }: Readonly<{ props: MobileComposerProps; tokens: AppTokensV2; onPaste?: () => void; onClear?: () => void }>) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { disabled, label, items: defaultItems } = buildComposerControls(props)
  const textAction = onClear ? { id: 'clear', label: props.words.clear, icon: 'x' }
    : onPaste ? { id: 'paste', label: props.words.paste, icon: 'clipboard' } : null
  const items = textAction ? [textAction, ...defaultItems] : defaultItems
  const showMenu = menuOpen && !disabled
  if (items.length === 0) return null
  return <Menu.Root open={showMenu} onOpenChange={setMenuOpen}><View testID="composer-controls" style={styles.controls}>
    <Menu.Trigger asChild disabled={disabled}>
      <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label}
        focusColor={tokens.primary}
        accessibilityState={{ disabled, expanded: showMenu }} aria-disabled={disabled} aria-expanded={showMenu} disabled={disabled}
        style={({ pressed }) => composerActionStyle(tokens, false, disabled, pressed)}>
        <Plus size={20} strokeWidth={2} color={tokens.fg3} />
      </InsetFocusPressable>
    </Menu.Trigger>
    <Menu.Content title={props.words.actions} items={items} onSelect={id => { if (id === 'clear') onClear?.(); else if (id === 'paste') onPaste?.(); else selectComposerAction(props, id) }} />
  </View></Menu.Root>
}

function PasteFitMeasure({ props, availableWidth, onPasteFit }: Readonly<{
  props: ComposerProps
  availableWidth: number | undefined
  onPasteFit: (fits: boolean) => void
}>) {
  return <Text testID="composer-paste-measure" pointerEvents="none" accessible={false}
    importantForAccessibility="no-hide-descendants"
    onTextLayout={event => onPasteFit(event.nativeEvent.lines.length <= 1)}
    style={[styles.placeholder, { opacity: 0 }, availableWidth === undefined ? null : { end: undefined, width: Math.max(0, availableWidth - 2 * styles.inputMetrics.paddingHorizontal) }]}>
    {props.words.inputLabel ?? props.words.placeholder}
  </Text>
}

type PlaceholderMeasurement = { fontScale: number; height: number }

function composerEmptyHeight(fontScale: number, placeholder: PlaceholderMeasurement | null, allowance: PlaceholderMeasurement | null, reserveAllowance: boolean) {
  const minimumHeight = 24 * fontScale + 24
  if (fontScale <= 1.3) return minimumHeight
  return Math.max(minimumHeight,
    placeholder?.fontScale === fontScale ? placeholder.height + 24 : minimumHeight,
    reserveAllowance && allowance?.fontScale === fontScale ? allowance.height + 24 : minimumHeight,
  )
}

function ComposerAllowanceMeasurements({ visible, inputLabel, onInputMeasure, onAllowanceMeasure }: Readonly<{
  visible: boolean
  inputLabel: string
  onInputMeasure: (height: number) => void
  onAllowanceMeasure: (height: number) => void
}>) {
  const { t } = useTranslation()
  if (!visible) return null
  return <>
    <Text testID="composer-input-placeholder-measure" pointerEvents="none" accessible={false}
      importantForAccessibility="no-hide-descendants" style={[styles.placeholder, { opacity: 0 }]}
      onLayout={event => onInputMeasure(event.nativeEvent.layout.height)}>{inputLabel}</Text>
    <Text testID="composer-allowance-placeholder-measure" pointerEvents="none" accessible={false}
      importantForAccessibility="no-hide-descendants" style={[styles.placeholder, { opacity: 0 }]}
      onLayout={event => onAllowanceMeasure(event.nativeEvent.layout.height)}>{t('shell.composer.limit.placeholder')}</Text>
  </>
}

function ComposerTextInput({ props, tokens, inputRef, onFocusChange, availableWidth, onPasteFit }: Readonly<{
  props: MobileComposerProps
  tokens: AppTokensV2
  inputRef: React.RefObject<TextInput | null>
  onFocusChange: (focused: boolean) => void
  availableWidth: number | undefined
  onPasteFit: (fits: boolean) => void
}>) {
  const layout = useConversationLayout()
  const { fontScale } = useWindowDimensions()
  const [contentHeight, setContentHeight] = useState(48)
  const [placeholderHeight, setPlaceholderHeight] = useState<PlaceholderMeasurement | null>(null)
  const [allowancePlaceholderHeight, setAllowancePlaceholderHeight] = useState<PlaceholderMeasurement | null>(null)
  const [placeholderLayout, setPlaceholderLayout] = useState<{ text: string; fontScale: number; fits: boolean } | null>(null)
  const largeText = fontScale > 1.3
  const reserveAllowance = largeText && Boolean(props.allowanceReason)
  const measureAllowance = props.value.length === 0 && reserveAllowance
  const measurePlaceholder = props.state === 'offline' || props.state === 'atLimit'
  const placeholderFits = largeText || !measurePlaceholder || (!placeholderHeight && !placeholderLayout)
    || (placeholderLayout?.text === props.words.placeholder && placeholderLayout.fontScale === fontScale && placeholderLayout.fits)
  const minimumHeight = 24 * fontScale + 24
  const maximumHeight = 5 * 24 * fontScale + 24
  const emptyHeight = composerEmptyHeight(fontScale, placeholderHeight, allowancePlaceholderHeight, Boolean(props.allowanceReason))
  const inputHeight = props.value.length === 0 ? emptyHeight : Math.min(maximumHeight, Math.max(minimumHeight, contentHeight))
  const inputDisabled = !isComposerEditable(props.state)
  return (
<Reanimated.View layout={layout} testID="composer-text-slot" style={[styles.textSlot, { minHeight: inputHeight }]}>
        <Text testID="composer-input-minimum" pointerEvents="none" accessible={false}
          importantForAccessibility="no-hide-descendants" numberOfLines={1}
          style={[styles.inputMetrics, styles.inputMinimum]}>{props.words.inputLabel ?? props.words.placeholder}</Text>
        <TypedTextInput
          ref={inputRef}
          accessibilityLabel={props.words.inputLabel ?? props.words.placeholder}
          accessibilityState={{ disabled: inputDisabled }}
          editable={!inputDisabled}
          multiline
          placeholderTextColor={tokens.fg3}
          value={props.value}
          onChangeText={props.onChangeValue}
          onContentSizeChange={(event) => setContentHeight(event.nativeEvent.contentSize.height)}
          onFocus={() => {
            onFocusChange(true)
            props.onInputFocus?.()
            props.onOpenConversation?.()
          }}
          onBlur={() => {
            onFocusChange(false)
            props.onInputBlur?.()
          }}
          onSubmitEditing={() => submitComposerFromKeyboard(props)}
          style={[styles.inputMetrics, styles.input, { color: tokens.fg1, height: inputHeight }]}
        />
        {props.state === 'idle' ? <PasteFitMeasure props={props} availableWidth={availableWidth} onPasteFit={onPasteFit} /> : null}
        {props.value.length === 0 && measurePlaceholder ? <Text
          testID="composer-placeholder-measure"
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          onTextLayout={event => setPlaceholderLayout({ text: props.words.placeholder, fontScale, fits: event.nativeEvent.lines.length <= 1 })}
          style={[styles.placeholder, { opacity: 0 }]}
        >{props.words.placeholder}</Text> : null}
        <ComposerAllowanceMeasurements visible={measureAllowance} inputLabel={props.words.inputLabel ?? props.words.placeholder}
          onInputMeasure={height => setPlaceholderHeight({ fontScale, height })}
          onAllowanceMeasure={height => setAllowancePlaceholderHeight({ fontScale, height })} />
        {props.value.length === 0 && placeholderFits ? <Text
          key={`${fontScale}:${props.words.placeholder}`}
          testID="composer-placeholder"
          pointerEvents="none"
          accessible={false}
          numberOfLines={largeText ? undefined : 1}
          onLayout={event => { if (!reserveAllowance) setPlaceholderHeight({ fontScale, height: event.nativeEvent.layout.height }) }}
          style={[styles.placeholder, { color: tokens.fg3 }, inputDisabled ? styles.disabled : null]}
        >{props.words.placeholder}</Text> : null}
        </Reanimated.View>
  )
}

function OpenConversationControl({ props, tokens, onLayout }: Readonly<{ props: MobileComposerProps; tokens: AppTokensV2; onLayout: (event: LayoutChangeEvent) => void }>) {
  const triggerRef = useRef<View>(null)
  const returnFocusPending = useRef(false)
  const conversationOpen = useUIStore(state => state.astraConversationOpen)
  useEffect(() => {
    if (conversationOpen || !returnFocusPending.current) return
    const timer = setTimeout(() => {
      returnFocusPending.current = false
      if (triggerRef.current) AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, 'focus')
    }, 0)
    return () => clearTimeout(timer)
  }, [conversationOpen])
  const [scale] = useState(() => new Animated.Value(1))
  const reducedMotion = usePrefersReducedMotion()
  function animate(toValue: number) {
    scale.stopAnimation()
    if (reducedMotion) { scale.setValue(1); return }
    Animated.timing(scale, {
      toValue, duration: mobileMotion.orbital.press.duration,
      easing: toAnimatedEasing(mobileMotion.easings.enter), useNativeDriver: true,
    }).start()
  }
  return <InsetFocusPressable ref={triggerRef} accessibilityRole="button" accessibilityLabel={props.conversationLabel}
      onLayout={onLayout}
      onPress={() => { returnFocusPending.current = true; props.onOpenConversation?.() }}
      onPressIn={() => animate(mobileMotion.orbital.press.scale)} onPressOut={() => animate(1)}
      style={({ pressed }) => [styles.openConversation, pressed ? { backgroundColor: tokens.bgHover } : null]}>
      <Animated.View style={{ transform: [{ scale }] }}><OrbitMascot size={20} /></Animated.View>
    </InsetFocusPressable>
}

function ComposerTextAction({ words, tokens, canClear, canPaste, inMenu, onClear, onPaste }: Readonly<{
  words: ComposerProps['words']; tokens: AppTokensV2; canClear: boolean; canPaste: boolean; inMenu: boolean; onClear: () => void; onPaste: () => void
}>) {
  if (inMenu || (!canClear && !canPaste)) return null
  return <InsetFocusPressable accessibilityRole="button" accessibilityLabel={canClear ? words.clear : words.paste}
    focusColor={tokens.primary}
    onPress={canClear ? onClear : onPaste}
    style={({ pressed }) => [styles.iconButton, pressed ? { backgroundColor: tokens.bgHover } : null]}>
    {canClear ? <X size={20} strokeWidth={2} color={tokens.fg2} /> : <ClipboardIcon size={20} strokeWidth={2} color={tokens.fg2} />}
  </InsetFocusPressable>
}

function ComposerTextControls({ props, tokens, inMenu, onPasteText, onClear, onLayout }: Readonly<{ props: ComposerProps; tokens: AppTokensV2; inMenu: boolean; onPasteText: (text: string) => void; onClear: () => void; onLayout: (event: LayoutChangeEvent) => void }>) {
  const canClear = props.state === 'idle' && props.value.length > 0
  const canPaste = props.state === 'idle' && props.value.length === 0
  const accountGeneration = useSyncExternalStore(subscribeToAccountGeneration, getAccountGeneration, getAccountGeneration)
  const clipboardScope = useRef({ active: false, pending: false })
  useEffect(() => {
    const scope = { active: true, pending: false }
    clipboardScope.current = scope
    return () => { scope.active = false }
  }, [props.state, props.value, accountGeneration])
  async function pasteMessage() {
    const scope = clipboardScope.current
    const { isAuthenticated, user } = useAuthStore.getState()
    const accountId = user?.userId
    if (scope.pending) return
    scope.pending = true
    try {
      const hasText = await Clipboard.hasStringAsync()
      const text = hasText ? await Clipboard.getStringAsync() : ''
      const session = useAuthStore.getState()
      if (!scope.active || accountGeneration !== getAccountGeneration()
        || session.isAuthenticated !== isAuthenticated || session.user?.userId !== accountId) return
      if (text.length === 0) useAppToastStore.getState().showInfo(props.words.nothingToPaste)
      else onPasteText(text)
    } catch (error) {
      captureError(error)
    } finally { scope.pending = false }
  }
  return <View testID="composer-text-controls" onLayout={onLayout} style={styles.textControls}>
  {(props.state !== 'recording' && props.state !== 'transcribing') ? <View testID="composer-text-action-slot" accessible={false} style={styles.textActionSlot}>
    <ComposerTextAction words={props.words} tokens={tokens} canClear={canClear} canPaste={canPaste} inMenu={inMenu} onClear={onClear} onPaste={() => void pasteMessage()} />
  </View> : null}
  <ComposerControls props={props} tokens={tokens} onPaste={canPaste && inMenu ? () => void pasteMessage() : undefined}
    onClear={canClear && inMenu ? onClear : undefined} />
  </View>
}

function composerSendStyle(tokens: AppTokensV2, accented: boolean, disabled: boolean, sending: boolean, pressed: boolean) {
  return [styles.sendButton,
    { backgroundColor: accented ? pressed ? tokens.primaryPressed : tokens.primary : tokens.bgWell },
    disabled && !sending ? styles.disabled : null,
  ]
}

function ComposerPrimaryControl({ props, tokens, onLayout, inputRef }: Readonly<{
  props: ComposerProps; tokens: AppTokensV2; onLayout: (event: LayoutChangeEvent) => void; inputRef: React.RefObject<TextInput | null>
}>) {
  const action = buildComposerPrimaryControl(props)
  if (action.kind === 'retry') return <ThemedIconButton tokens={tokens} label={action.label} onLayout={onLayout} onClick={() => { inputRef.current?.focus(); action.onSelect() }}><RefreshCw size={20} strokeWidth={2} accessible={false} /></ThemedIconButton>
  const testIds = {
    send: action.accented ? 'composer-send-accent' : 'composer-send-neutral',
    stop: 'composer-stop-recording', microphone: 'composer-microphone',
  }
  const color = action.accented ? tokens.fgOnPrimary : tokens.fg3
  return <InsetFocusPressable testID={testIds[action.kind]} onLayout={onLayout}
    focusColor={tokens.primary} focusContrastColor={action.accented ? tokens.bg : undefined}
    accessibilityRole="button" accessibilityLabel={action.label}
    accessibilityState={{ disabled: action.disabled }} disabled={action.disabled} onPress={() => {
      if (action.kind === 'send' && !action.disabled) inputRef.current?.focus()
      action.onSelect()
    }}
    style={({ pressed }) => action.kind === 'send'
      ? composerSendStyle(tokens, action.accented, action.disabled, props.state === 'sending', pressed)
      : composerActionStyle(tokens, action.accented, action.disabled, pressed)}>
    {action.kind === 'send' ? <ArrowUp size={20} strokeWidth={2} color={color} />
      : action.kind === 'stop' ? <Square size={16} fill={color} color={color} /> : <Mic size={20} strokeWidth={2} color={color} />}
  </InsetFocusPressable>
}

function ComposerInputRow({ props, tokens, inputRef }: Readonly<{ props: MobileComposerProps; tokens: AppTokensV2; inputRef: React.RefObject<TextInput | null> }>) {
  const [focused, setFocused] = useState(false)
  const [pasteInMenu, setPasteInMenu] = useState(false)
  const [widths, setWidths] = useState({ field: 0, entry: 0, actions: 0, send: 0 })
  function measureWidth(part: keyof typeof widths, event: LayoutChangeEvent) {
    const width = event.nativeEvent.layout.width
    setWidths(previous => previous[part] === width ? previous : { ...previous, [part]: width })
  }
  const hasConversationEntry = Boolean(props.onOpenConversation && props.conversationLabel)
  const conversationEntryWidth = hasConversationEntry ? widths.entry : 0
  const availableWidth = widths.field > 0 && widths.actions > 0 && widths.send > 0
    && (conversationEntryWidth > 0 || !hasConversationEntry)
    ? widths.field - 2 * styles.field.padding - conversationEntryWidth - widths.actions - widths.send - styles.trailingControls.gap
    : undefined
  const pasteFocus = useRef<string | null>(null)
  useEffect(() => {
    if (pasteFocus.current === null || props.value !== pasteFocus.current || props.state !== 'idle') return
    const end = pasteFocus.current.length
    pasteFocus.current = null
    inputRef.current?.focus()
    inputRef.current?.setSelection(end, end)
  }, [props.value, props.state, inputRef])
  const inputDisabled = !isComposerEditable(props.state)
  const isRecording = props.state === 'recording'
  const isTranscribing = props.state === 'transcribing'
  function clearMessage() { props.onChangeValue(''); inputRef.current?.focus() }

  return (
    <ConversationComposerMotion source={!!props.onOpenConversation} destination={!!props.autoFocus} testID="composer-field" onLayout={event => measureWidth('field', event)} style={[styles.field, { backgroundColor: tokens.bgField }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fieldOutline, composerFieldStyle(tokens, focused, inputDisabled)]} />
      <View testID="composer-leading-controls" style={[styles.leadingControls, isRecording && styles.voiceLeadingControls]}>
      {props.onOpenConversation && props.conversationLabel ? (
          <OpenConversationControl props={props} tokens={tokens} onLayout={event => measureWidth('entry', event)} />
      ) : null}
        {isRecording || isTranscribing ? <VoiceStatus state={props.state} words={props.voiceWords} tokens={tokens} /> : <ComposerTextInput props={props} tokens={tokens} inputRef={inputRef} onFocusChange={setFocused} availableWidth={availableWidth} onPasteFit={fits => setPasteInMenu(!fits)} />}
      </View>

      <View testID="composer-trailing-controls" style={styles.trailingControls}>
        <ComposerTextControls props={props} tokens={tokens} inMenu={pasteInMenu} onLayout={event => measureWidth('actions', event)} onClear={clearMessage} onPasteText={text => {
          pasteFocus.current = text
          props.onChangeValue(text)
        }} />

      <ComposerPrimaryControl props={props} tokens={tokens} inputRef={inputRef} onLayout={event => measureWidth('send', event)} />
      </View>
    </ConversationComposerMotion>
  )
}

function ComposerError({ props, tokens }: Readonly<{ props: ComposerProps; tokens: AppTokensV2 }>) {
  if (!props.errorMessage && !props.errorRecovery) return null
  return <View style={styles.limitStatus}>
    {props.errorMessage ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive"
      style={[styles.limitReason, { color: tokens.statusBadText }]}>{props.errorMessage}</Text> : null}
    {props.errorRecovery ? <MotionPressable focusInset accessibilityRole="button" accessibilityLabel={props.errorRecovery.label} onPress={props.errorRecovery.onSelect}
      style={({ pressed }) => [styles.retry, pressed ? { backgroundColor: tokens.bgHover } : null]}>
      <Text style={[styles.retryText, { color: tokens.fg2 }]}>{props.errorRecovery.label}</Text>
    </MotionPressable> : null}
  </View>
}

function PromptQueue({ props, tokens }: Readonly<{ props: ComposerProps; tokens: AppTokensV2 }>) {
  const [selectedPrompt, setSelectedPrompt] = useState<string | null>(null)
  return <>
      {props.queue?.items.length ? <View accessibilityLabel={props.queue.label} style={styles.tray}>
        {props.queue.items.map(prompt => <View key={prompt.id} style={[styles.attachmentRow, { backgroundColor: tokens.bgWell, borderColor: tokens.hairline }]}>
          <InsetFocusPressable accessibilityRole="button" accessibilityLabel={prompt.content} onPress={() => setSelectedPrompt(prompt.content)}
            style={({ pressed }) => [styles.attachmentNameControl, pressed ? { backgroundColor: tokens.bgHover } : null]}><PersonalText style={[styles.attachmentName, { color: tokens.fg2 }]}>{prompt.content}</PersonalText></InsetFocusPressable>
          {props.queue?.canSend ? <InsetFocusPressable accessibilityRole="button" accessibilityLabel={props.queue.sendLabel(prompt.content)} onPress={() => props.queue?.onSend(prompt.id)}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: pressed ? tokens.bgHover : 'transparent' }]}><ArrowUp size={20} color={tokens.fg2} /></InsetFocusPressable> : null}
          <InsetFocusPressable accessibilityRole="button" accessibilityLabel={props.queue?.removeLabel(prompt.content)} onPress={() => props.queue?.onRemove(prompt.id)}
            style={({ pressed }) => [styles.iconButton, { backgroundColor: pressed ? tokens.bgHover : 'transparent' }]}><X size={20} color={tokens.fg2} /></InsetFocusPressable>
        </View>)}
      </View> : null}
      {props.queue?.pausedReason ? <Text accessibilityLiveRegion="polite" style={[styles.allowanceText, { color: tokens.fg2 }]}>{props.queue.pausedReason}</Text> : null}
      {props.replyControl ? <InsetFocusPressable accessibilityRole="button" accessibilityLabel={props.replyControl.label} onPress={props.replyControl.onStop}
        style={({ pressed }) => [styles.retry, { backgroundColor: pressed ? tokens.bgHover : 'transparent' }]}><Square size={20} color={tokens.fg2} /><Text style={[styles.retryText, { color: tokens.fg2 }]}>{props.replyControl.label}</Text></InsetFocusPressable> : null}
    {selectedPrompt && props.queue ? <Sheet title={props.queue.label} onClose={() => setSelectedPrompt(null)}><PersonalText expanded style={[styles.fullAttachmentName, { color: tokens.fg1 }]}>{selectedPrompt}</PersonalText></Sheet> : null}
  </>
}

function ComposerContent({ props, tokens, focusTarget }: Readonly<{ props: MobileComposerProps; tokens: AppTokensV2; focusTarget: React.RefObject<TextInput | null> }>) {
  const attachments = props.attachments ?? []
  const hasAttachments = attachments.length > 0
  const showAllowanceStatus = Boolean(props.allowanceReason && props.renewalHint)
    && (props.state === 'idle' || props.state === 'sending' || props.state === 'atLimit')
  return <>
      {hasAttachments && props.attachWords && props.onAttachRemove ? (
        <AttachmentTray
          attachments={attachments}
          words={props.attachWords}
          onRemove={props.onAttachRemove}
          tokens={tokens}
        />
      ) : null}

      <PromptQueue props={props} tokens={tokens} />
      <ComposerError props={props} tokens={tokens} />
      {showAllowanceStatus ? <AllowanceStatus props={props} tokens={tokens} focusTarget={focusTarget} /> : <ComposerStatus props={props} tokens={tokens} focusTarget={focusTarget} />}
      <ComposerInputRow props={props} tokens={tokens} inputRef={focusTarget} />
      {!showAllowanceStatus && props.usageMessage ? <Text testID="composer-usage" style={[styles.usage, { color: tokens.fg3 }]}>{props.usageMessage}</Text> : null}
  </>
}

export function Composer(props: Readonly<MobileComposerProps>) {
  const contentStyle = useShellContentStyle(SPACING.s16)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const inputDisabled = !isComposerEditable(props.state)
  const attachments = props.attachments ?? []
  const hasAttachments = attachments.length > 0
  const canRetry = props.onRetry !== undefined
  useVoiceAnnouncement(props)

  const focusTarget = useRef<TextInput>(null)
  useEffect(() => registerComposerInput(focusTarget), [])
  const composerRef = useRef<View>(null)
  const focusedTarget = useRef<'container' | 'input' | null>(null)
  const autoFocusApplied = useRef(false)
  useEffect(() => {
    if (!props.inputSelection) return
    focusTarget.current?.focus()
    focusTarget.current?.setSelection(props.inputSelection.start, props.inputSelection.end)
  }, [props.inputSelection])
  useEffect(() => {
    if (!props.autoFocus) {
      autoFocusApplied.current = false
      return
    }
    const initialFocus = !autoFocusApplied.current
    autoFocusApplied.current = true
    if (inputDisabled && (initialFocus || focusedTarget.current === 'input')) {
      composerRef.current?.setNativeProps({ hasTVPreferredFocus: true })
    }
    else if (!inputDisabled && (initialFocus || focusedTarget.current === 'container')) {
      focusTarget.current?.focus()
      if (initialFocus) focusTarget.current?.setSelection(props.value.length, props.value.length)
    }
  }, [inputDisabled, props.autoFocus, props.value])
  const testID = [
    'composer',
    props.state,
    hasAttachments ? 'attachments' : null,
    canRetry ? 'retry' : null,
  ].filter(Boolean).join('-')

  return (
    <View
      ref={composerRef}
      focusable={props.autoFocus}
      onFocus={(event) => {
        const target = event.nativeEvent.target
        focusedTarget.current = target === findNodeHandle(composerRef.current)
          ? 'container'
          : target === findNodeHandle(focusTarget.current) ? 'input' : null
      }}
      onBlur={() => { focusedTarget.current = null }}
      testID={testID}
      accessibilityState={{ busy: props.state === 'sending' }}
      style={[styles.root, { backgroundColor: tokens.bg, borderTopColor: tokens.hairline }]}
    >
      <ShellSideInsetsContext.Provider value={true}><View testID="composer-content" style={[styles.content, contentStyle]}>
      <ComposerContent props={props} tokens={tokens} focusTarget={focusTarget} />
      </View></ShellSideInsetsContext.Provider>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'column',
  },
  content: { gap: 12, padding: SPACING.s16 },
  suggestionStrip: { minWidth: 0 },
  tray: {
    gap: 8,
  },
  attachmentRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SPACING.s12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  attachmentNameControl: {
    minHeight: 48,
    minWidth: 0,
    flex: 1,
    paddingVertical: SPACING.s8,
    justifyContent: 'center',
    borderRadius: 8,
    overflow: 'hidden',
  },
  fullAttachmentName: {
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 24,
  },
  attachmentName: {
    minWidth: 0,
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  suggestions: {
    gap: COMPOSER_CHIP_GAP,
    alignItems: 'flex-start',
  },
  suggestion: {
    minHeight: 48,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: COMPOSER_CHIP_GAP,
    paddingHorizontal: SPACING.s12,
    paddingVertical: SPACING.s12,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  suggestionContent: {
    minWidth: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: COMPOSER_CHIP_GAP,
  },
  suggestionIcon: {
    flexShrink: 0,
    justifyContent: 'center',
  },
  suggestionText: {
    minWidth: 0,
    flexShrink: 1,
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    lineHeight: 20,
  },
  voiceStatus: {
    minHeight: 48,
    minWidth: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingStart: SPACING.s8,
    paddingEnd: SPACING.s4,
  },
  voiceRecording: {
    flex: 1,
  },
  recordingTime: {
    fontFamily: 'GeistMono_400Regular',
    fontVariant: ['tabular-nums'],
    fontSize: 14,
  },
  voiceWord: {
    flexShrink: 1,
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  usage: { fontFamily: 'GeistMono_400Regular', fontSize: 12, lineHeight: 16.8, letterSpacing: 0.24, fontVariant: ['tabular-nums'] },
  allowanceText: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  allowanceSlot: { minHeight: 96 },
  allowancePreview: { opacity: 0 },
  allowanceUsage: { position: 'absolute', top: 0, start: 0, end: 0 },
  limitReason: {
    minHeight: 48,
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
  },
  limitStatus: {
    gap: 8,
  },
  openConversation: {
    minWidth: 48,
    maxWidth: '100%',
    flexDirection: 'row',
    gap: SPACING.s8,
    paddingHorizontal: SPACING.s8,
    paddingVertical: SPACING.s4,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    overflow: 'hidden',
  },
  field: {
    minHeight: 56,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: INTERACTION_FILL_CLEARANCE,
    borderRadius: 28,
  },
  fieldOutline: {
    borderRadius: 28,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textControls: {
    minWidth: 48,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: INTERACTION_FILL_CLEARANCE,
  },
  textActionSlot: {
    width: 48,
    minHeight: 48,
  },
  trailingControls: {
    maxWidth: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: INTERACTION_FILL_CLEARANCE,
  },
  leadingControls: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 'auto',
    minWidth: 0,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  voiceLeadingControls: {
    flexBasis: 0,
  },
  textSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    minWidth: 0,
    maxWidth: '100%',
    position: 'relative',
  },
  placeholder: {
    position: 'absolute',
    start: 8,
    end: 8,
    top: 12,
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 24,
  },
  inputMetrics: {
    paddingHorizontal: SPACING.s8,
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 24,
  },
  inputMinimum: {
    height: 0,
    color: 'transparent',
  },
  input: {
    width: '100%',
    minHeight: 48,
    minWidth: 0,
    paddingVertical: SPACING.s12,
    textAlignVertical: 'top',
  },
  iconButton: {
    width: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    overflow: 'hidden',
  },
  sendButton: {
    width: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.4,
  },
  retry: {
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: SPACING.s12,
    minHeight: 48,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  retryText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    textDecorationLine: 'underline',
  },
})

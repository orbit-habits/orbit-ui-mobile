import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, Text, View } from 'react-native'
import { QuestionBlockController, questionBlockStatus, type QuestionBlockProps, type QuestionControlProps, type QuestionWords } from '@orbit/shared/chat'
import { AskStage, useAskPublish } from './ask-stage'
import { PillButton } from '@/components/ui/pill-button'
import { Check, Lock } from '@/components/ui/icons'
import { focusComposerInput } from '@/lib/composer-focus'
import { focusAfterMount } from '@/lib/focus-after-mount'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { QuestionControls } from './question-controls'
import { useFocusQuestionInView, useQuestionInView } from './question-in-view'

const noAnchor = () => {}

function QuestionPanel({ invalid, firstInvalid, validationAttempt, showPrompt, anchor, ...props }: QuestionControlProps & { invalid: boolean; firstInvalid: boolean; validationAttempt: number; showPrompt: boolean; anchor: (node: Text | null) => void }) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const prompt = useRef<Text>(null)
  const lastValidation = useRef(0)
  useEffect(() => {
    if (lastValidation.current === validationAttempt) return
    lastValidation.current = validationAttempt
    if (firstInvalid) return focusAfterMount(prompt.current)
  }, [firstInvalid, validationAttempt])
  const hasPrompt = showPrompt || invalid
  return <View style={{ minWidth: 0, gap: 12 }}>
    {hasPrompt ? <Text ref={(node) => { prompt.current = node; anchor(node) }} accessibilityRole="header" accessibilityHint={invalid ? t('chat.question.required') : undefined} style={{ fontSize: 16, lineHeight: 24, fontFamily: 'Geist_500Medium', color: tokens.fg1 }}>{props.question.prompt}</Text> : null}
    <QuestionControls {...props} />
    <Text style={{ fontSize: 14, lineHeight: 20, color: tokens.statusBadText }}>{invalid ? t('chat.question.required') : ''}</Text>
  </View>
}

function closeHandler(props: QuestionBlockProps, controller: QuestionBlockController, words: QuestionWords): (() => void) | undefined {
  if (!props.interaction?.close) return undefined
  return () => {
    void controller.close(props, words)
    focusComposerInput()
    AccessibilityInfo.announceForAccessibility(words.closed)
  }
}

function ClosedLine({ text, title, answered, focus, tokens }: Readonly<{ text: string; title: string | null; answered: boolean; focus: (element: View | null) => void; tokens: ReturnType<typeof createTokensV2> }>) {
  const Glyph = answered ? Check : Lock
  return <>
    {title ? <Text style={{ marginBottom: 4, fontSize: 15, lineHeight: 21, fontFamily: 'Geist_500Medium', color: tokens.fg2 }}>{title}</Text> : null}
    <View accessible accessibilityLabel={text} tabIndex={-1} ref={focus} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      <Glyph size={20} strokeWidth={1.5} accessible={false} color={tokens.fg3} /><Text accessible={false} style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, color: tokens.fg3 }}>{text}</Text>
    </View>
  </>
}

export function QuestionBlock(props: QuestionBlockProps) {
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [controller] = useState(() => new QuestionBlockController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const root = useRef<View>(null)
  const questions = props.block.questions
  const inView = useQuestionInView(questions, state)
  const anchorQuestion = useFocusQuestionInView(inView.enabled, inView.index)
  const words: QuestionWords = { yes: t('common.yes'), no: t('common.no'), answered: options => t('chat.choice.answered', { options }),
    closed: t('chat.choice.closed'), alreadyAnswered: t('chat.choice.alreadyAnswered'), invalid: t('chat.choice.invalid'), error: t('chat.choice.error'),
    offline: t('chat.choice.offline'), limit: props.interaction?.limitReason ?? t('chat.choice.limit', { allowance: props.interaction?.allowance ?? 0 }), acting: t('chat.choice.acting') }
  const view = questionBlockStatus(props, state, words, i18n.language)
  const { focusWhenClosed } = controller
  const focusClosed = useCallback((element: View | null) => {
    if (!element || !focusWhenClosed) return
    element.focus()
    return focusAfterMount(element)
  }, [focusWhenClosed])
  const currentIndex = inView.enabled ? inView.index : 0
  const current = questions[currentIndex]!
  const controlWords = { yes: words.yes, no: words.no, recommended: t('chat.placement.recommended'), freeText: t('chat.choice.freeText'), required: t('common.required') }
  const onClose = closeHandler(props, controller, words)
  const last = !inView.enabled || inView.index === questions.length - 1
  const captionLines = [props.block.title, inView.enabled ? t('chat.choice.position', { position: inView.index + 1, total: questions.length }) : undefined,
    props.block.progress ? t('chat.choice.position', { position: props.block.progress.current, total: props.block.progress.total }) : undefined,
    inView.enabled ? undefined : t('chat.question.progress', { answered: view.completed, total: questions.length })].filter(Boolean)
  const open = <AskStage heading={current.prompt} headingRef={anchorQuestion} caption={captionLines.join(' · ')} lead={props.block.intro || undefined}
    back={inView.enabled && inView.index > 0 ? { label: t('chat.question.previous'), onPress: () => inView.move(-1) } : undefined}
    ways={<>
      {last ? <PillButton loading={state.acting} disabled={view.submitDisabled} onPress={() => void controller.submit(props, words, i18n.language, focusMovedAwayFrom(root))}>{t('chat.choice.submit')}</PillButton>
        : <PillButton onPress={() => inView.move(1)}>{t('chat.question.next')}</PillButton>}
      {onClose ? <PillButton variant="ghost" disabled={view.closeDisabled} onPress={onClose}>{t('chat.question.skip')}</PillButton> : null}
    </>}
    status={<Text accessibilityLiveRegion="polite" accessibilityRole={view.statusError ? 'alert' : undefined} style={{ fontSize: 14, lineHeight: 20, color: view.statusError ? tokens.statusBadText : tokens.fg3 }}>{view.status}</Text>}>
    {inView.shown.map((question) => <QuestionPanel key={question.id} question={question} answer={state.answers[question.id]} disabled={view.disabled} controller={controller} words={controlWords}
      invalid={state.invalidIds.includes(question.id)} firstInvalid={state.invalidIds[0] === question.id} validationAttempt={state.validationAttempt} showPrompt={false} anchor={noAnchor} />)}
  </AskStage>
  const hosted = useAskPublish(open, !view.closed)
  return <View ref={root} style={{ minWidth: 0 }} testID="answer-block-question">
    {view.closed ? <ClosedLine text={view.closed} title={view.title} answered={view.answered} focus={focusClosed} tokens={tokens} /> : hosted ? null : open}
  </View>
}

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, findNodeHandle, Text, View } from 'react-native'
import { QuestionBlockController, questionBlockStatus, type QuestionBlockProps, type QuestionControlProps, type QuestionWords } from '@orbit/shared/chat'
import { BlockFrame } from '@/components/ui/block-frame'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowUp, Check, Lock } from '@/components/ui/icons'
import { focusComposerInput } from '@/lib/composer-focus'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { QuestionControls } from './question-controls'
import { QuestionCounters, QuestionInViewNav, questionFrameTitle, useFocusQuestionInView, useQuestionInView } from './question-in-view'

function QuestionPanel({ invalid, firstInvalid, validationAttempt, showPrompt, anchor, ...props }: QuestionControlProps & { invalid: boolean; firstInvalid: boolean; validationAttempt: number; showPrompt: boolean; anchor: (node: Text | null) => void }) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const prompt = useRef<Text>(null)
  const lastValidation = useRef(0)
  useEffect(() => {
    if (lastValidation.current === validationAttempt) return
    lastValidation.current = validationAttempt
    if (firstInvalid && prompt.current) {
      const handle = findNodeHandle(prompt.current)
      if (handle !== null) AccessibilityInfo.setAccessibilityFocus(handle)
    }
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
  const view = questionBlockStatus(props, state, words)
  const { focusWhenClosed } = controller
  const focusClosed = useCallback((element: View | null) => {
    if (!element || !focusWhenClosed) return
    element.focus()
    const handle = findNodeHandle(element)
    if (handle !== null) AccessibilityInfo.setAccessibilityFocus(handle)
  }, [focusWhenClosed])
  const frameTitle = props.block.title || questions[0]!.prompt
  const titleContent = questionFrameTitle({ inView, blockTitle: props.block.title, first: questions[0]!, invalidIds: state.invalidIds, anchor: anchorQuestion, color: tokens.fg1 })
  const Glyph = view.answered ? Check : Lock
  const controlWords = { yes: words.yes, no: words.no, recommended: t('chat.placement.recommended'), freeText: t('chat.choice.freeText'), required: t('common.required') }
  return <View ref={root} style={{ minWidth: 0 }} testID="answer-block-question">
    {view.closed ? <View accessible accessibilityLabel={view.closed} tabIndex={-1} ref={focusClosed} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      <Glyph size={20} strokeWidth={1.5} accessible={false} color={tokens.fg3} /><Text accessible={false} style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, color: tokens.fg3 }}>{view.closed}</Text>
    </View> : <BlockFrame state={state.acting ? 'acting' : 'resting'} title={frameTitle} wrapTitle items={[]} titleContent={titleContent}
      onClose={closeHandler(props, controller, words)} closeDisabled={view.closeDisabled}
      body={<View style={{ minWidth: 0, gap: 24 }}>
        {props.block.intro ? <Text style={{ fontSize: 16, lineHeight: 24, color: tokens.fg2 }}>{props.block.intro}</Text> : null}
        <QuestionCounters progress={props.block.progress} answered={inView.enabled ? null : view.completed} total={props.block.questions.length} color={tokens.fg3} />
        {inView.enabled ? <QuestionInViewNav index={inView.index} total={questions.length} onMove={inView.move} /> : null}
        {inView.shown.map((question) => <QuestionPanel key={question.id} question={question} answer={state.answers[question.id]} disabled={view.disabled} controller={controller} words={controlWords}
          invalid={state.invalidIds.includes(question.id)} firstInvalid={state.invalidIds[0] === question.id} validationAttempt={state.validationAttempt} showPrompt={Boolean(props.block.title) || questions.indexOf(question) > 0} anchor={anchorQuestion} />)}
      </View>}
      actions={<View style={{ minWidth: 0, width: '100%', alignItems: 'flex-end', gap: 8 }}>
        <IconButton label={t('chat.choice.submit')} loading={state.acting} disabled={view.submitDisabled} onClick={() => void controller.submit(props, words, i18n.language, focusMovedAwayFrom(root))}><ArrowUp size={20} accessible={false} /></IconButton>
        <Text accessibilityLiveRegion="polite" accessibilityRole={view.statusError ? 'alert' : undefined} style={{ fontSize: 14, lineHeight: 20, color: view.statusError ? tokens.statusBadText : tokens.fg3 }}>{view.status}</Text>
      </View>} />}
  </View>
}

import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, Text, View } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { AnswerBlockController, getAnswerBlockView, type AnswerBlockProps, type AnswerBlockView, type AnswerBlockState, type AnswerTranslator } from '@orbit/shared/chat'
import { Answers } from '@/components/kit/answers'
import { BlockFrame } from './block-frame'
import { AskStage, useAskPublish } from './ask-stage'
import { PickRows } from './pick-rows'
import { OwnWords } from './question-controls'
import { PillButton } from '@/components/ui/pill-button'
import { Check, Lock } from '@/components/ui/icons'
import { focusComposerInput } from '@/lib/composer-focus'
import { focusAfterMount } from '@/lib/focus-after-mount'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'

type AnswerContentProps = Readonly<{
  view: AnswerBlockView
  state: AnswerBlockState
  controller: AnswerBlockController
  submit: () => Promise<void>
}>

function AnswerBody({ view, state, controller, submit }: AnswerContentProps) {
  const picking = view.options.some(option => option.personal)
  return <View style={{ minWidth: 0, gap: 4 }}>
    {picking
      ? <PickRows label={view.title} rows={view.options.map(option => ({ id: option.id, label: option.label, description: option.description, selected: option.selected, disabled: view.disabled }))} onToggle={id => controller.check(id, !state.selectedIds.includes(id))} />
      : <Answers large label={view.title} multiple={!view.single} options={view.options.map(option => ({ value: option.id, label: option.label, hint: option.description, disabled: view.disabled }))}
        value={view.single ? (state.selectedIds[0] ?? null) : state.selectedIds} onChange={id => view.single ? controller.select(id) : controller.check(id, !state.selectedIds.includes(id))} />}
    {view.freeTextLabel ? <OwnWords label={view.freeTextLabel} value={state.freeText} onChange={controller.setFreeText} onSubmit={() => void submit()} disabled={view.disabled} /> : null}
  </View>
}

function AnswerSubmit({ view, submit }: Pick<AnswerContentProps, 'view' | 'submit'>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <View style={{ minWidth: 0, alignItems: 'flex-start', width: '100%', gap: 8 }}>
    <PillButton loading={view.acting} disabled={view.submitDisabled} onPress={() => void submit()}>{view.submitLabel}</PillButton>
    <Text accessibilityLiveRegion="polite" accessibilityRole={view.statusError ? 'alert' : undefined} style={{ color: view.statusError ? tokens.statusBadText : tokens.fg3, fontSize: 13, lineHeight: 19 }}>{view.status}</Text>
  </View>
}

function TerminalAnswer({ text, answered, focus }: Readonly<{ text: string; answered: boolean; focus: boolean }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const focusLine = useCallback((element: View | null) => {
    if (!element || !focus) return
    element.focus()
    return focusAfterMount(element)
  }, [focus])
  const Glyph = answered ? Check : Lock
  return <View accessible accessibilityLabel={text} tabIndex={-1} ref={focusLine} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
    <Glyph accessible={false} size={20} strokeWidth={1.5} color={tokens.fg3} />
    <Text accessible={false} style={{ flex: 1, minWidth: 0, color: tokens.fg3, fontSize: 14, lineHeight: 20, fontFamily: 'Geist_400Regular' }}>{text}</Text>
  </View>
}

function closeHandler(closable: boolean, props: AnswerBlockProps, controller: AnswerBlockController, t: AnswerTranslator): (() => void) | undefined {
  if (!closable) return undefined
  return () => {
    void controller.close(props, t)
    focusComposerInput()
    AccessibilityInfo.announceForAccessibility(t('closed'))
  }
}

export function AnswerBlock(props: AnswerBlockProps) {
  const { t: translate, i18n } = useTranslation()
  const t: AnswerTranslator = (key, values) => translate(`chat.choice.${key}`, values)
  const [controller] = useState(() => new AnswerBlockController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const view = getAnswerBlockView(props, state, t, i18n.language)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const root = useRef<View>(null)
  const submit = () => controller.submit(props, t, i18n.language, focusMovedAwayFrom(root))

  const onClose = closeHandler(view.closable, props, controller, t)
  const picking = view.options.some(option => option.personal)
  const stage = <AskStage heading={view.title}
    ways={<>
      <PillButton loading={view.acting} disabled={view.submitDisabled} onPress={() => void submit()}>{view.submitLabel}</PillButton>
      {onClose ? <PillButton variant="ghost" disabled={view.closeDisabled} onPress={onClose}>{translate('chat.question.skip')}</PillButton> : null}
    </>}
    status={<Text accessibilityLiveRegion="polite" accessibilityRole={view.statusError ? 'alert' : undefined} style={{ color: view.statusError ? tokens.statusBadText : tokens.fg3, fontSize: 13, lineHeight: 19 }}>{view.status}</Text>}>
    <AnswerBody view={view} state={state} controller={controller} submit={submit} />
  </AskStage>
  const hosted = useAskPublish(stage, !view.closed && !picking)
  let content: ReactNode = null
  if (view.closed) content = <TerminalAnswer text={view.closed} answered={view.answered} focus={controller.focusWhenClosed} />
  else if (picking) content = <BlockFrame state={view.acting ? 'acting' : 'resting'} title={view.title} wrapTitle items={[]} onClose={onClose} closeDisabled={view.closeDisabled}
    body={<AnswerBody view={view} state={state} controller={controller} submit={submit} />}
    actions={<AnswerSubmit view={view} submit={submit} />} />
  else if (!hosted) content = stage
  return <View ref={root} style={{ minWidth: 0 }} testID={`answer-block-${props.definition.kind}`}>{content}</View>
}

import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, Text, View } from 'react-native'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PressSwap } from '@/components/motion/press-toned'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { AnswerBlockController, answerUsesQuickOptions, getAnswerBlockView, type AnswerBlockProps, type AnswerBlockView, type AnswerBlockState, type AnswerTranslator } from '@orbit/shared/chat'
import { BlockFrame } from '@/components/ui/block-frame'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'
import { CheckRow } from '@/components/ui/check-row'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitBlockRow } from './habit-block-row'
import { IconButton } from '@/components/ui/icon-button'
import { Proposed } from '@/components/ui/proposed'
import { Input } from '@/components/ui/input'
import { OptionCard, useOptionGridStyle } from '@/components/ui/option-card'
import { useFlag } from '@/hooks/use-flag'
import { Check, Lock, ArrowUp } from '@/components/ui/icons'
import { focusComposerInput } from '@/lib/composer-focus'
import { focusAfterMount } from '@/lib/focus-after-mount'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'

type AnswerContentProps = Readonly<{
  view: AnswerBlockView
  state: AnswerBlockState
  controller: AnswerBlockController
  submit: () => Promise<void>
}>

function AnswerOptions({ view, controller }: Pick<AnswerContentProps, 'view' | 'controller'>) {
  return view.options.map(option => view.single
    ? <RadioRow selection hideMeta wrapLabel key={option.id} label={option.label} description={option.description}
        meta={option.position} selected={option.selected} onSelect={() => controller.select(option.id)}
        {...(view.disabled ? { disabled: true as const, reasonScope: 'group' as const } : { disabled: false as const })} />
    : <Proposed appearance="plain" key={option.id} proposed={option.proposed} scope="row" label={view.proposedLabel} inset keepMounted>
        {option.personal ? <HabitBlockRow proposed={option.proposed} title={option.label} meta={option.description} expanded={option.expanded}
          onOpen={() => controller.toggleExpanded(option.id)} control={<MotionPressable data-slot="check-row-control" accessibilityRole="checkbox" accessibilityLabel={option.label} accessibilityState={{ checked: option.selected, disabled: view.disabled }} disabled={view.disabled} onPress={() => controller.check(option.id, !option.selected)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>{({ press }) => <PressSwap press={press} rest={<HabitCheck status={option.selected ? 'done' : 'empty'} />} down={<HabitCheck status={option.selected ? 'done' : 'empty'} feedback />} />}</MotionPressable>} />
          : <CheckRow selection wrapLabel label={option.label} description={option.description} checked={option.selected} disabled={view.disabled} onChange={checked => controller.check(option.id, checked)} />}
      </Proposed>)
}

function AnswerQuickOptions({ view, controller }: Pick<AnswerContentProps, 'view' | 'controller'>) {
  const optionGrid = useOptionGridStyle()
  return <View role="group" accessibilityLabel={view.title} style={optionGrid}>
    {view.options.map(option => <OptionCard key={option.id} personal={option.personal} label={option.label} selected={option.selected} disabled={view.disabled}
      onSelect={() => view.single ? controller.select(option.id) : controller.check(option.id, !option.selected)} />)}
  </View>
}

function AnswerBody({ view, state, controller, submit }: AnswerContentProps) {
  const quickOptions = useFlag('orbit_guided_flows') && answerUsesQuickOptions(view)
  return <View style={{ minWidth: 0, gap: 16 }}>
    {quickOptions ? <AnswerQuickOptions view={view} controller={controller} /> : view.single ? <RadioGroup accessibilityLabel={view.title}><AnswerOptions view={view} controller={controller} /></RadioGroup> : <View role="group" accessibilityLabel={view.title}><AnswerOptions view={view} controller={controller} /></View>}
    {view.freeTextLabel ? <Input label={view.freeTextLabel} value={state.freeText} onChange={controller.setFreeText} maxLength={500} disabled={view.disabled} onSubmit={() => void submit()} /> : null}
  </View>
}

function AnswerSubmit({ view, submit }: Pick<AnswerContentProps, 'view' | 'submit'>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <View style={{ minWidth: 0, alignItems: 'flex-end', width: '100%', gap: 8 }}>
    <View style={{ alignSelf: 'flex-end' }}><IconButton label={view.submitLabel} loading={view.acting} disabled={view.submitDisabled} onClick={() => void submit()}><ArrowUp size={20} accessible={false} /></IconButton></View>
    <Text accessibilityLiveRegion="polite" accessibilityRole={view.statusError ? 'alert' : undefined} style={{ color: view.statusError ? tokens.statusBadText : tokens.fg3, fontSize: 14, lineHeight: 20 }}>{view.status}</Text>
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
  const view = getAnswerBlockView(props, state, t)
  const root = useRef<View>(null)
  const submit = () => controller.submit(props, t, i18n.language, focusMovedAwayFrom(root))

  return <View ref={root} style={{ minWidth: 0 }} testID={`answer-block-${props.definition.kind}`}>
    {view.closed ? <TerminalAnswer text={view.closed} answered={view.answered} focus={controller.focusWhenClosed} /> : <BlockFrame state={view.acting ? 'acting' : 'resting'} title={view.title} wrapTitle items={[]}
      onClose={closeHandler(view.closable, props, controller, t)} closeDisabled={view.closeDisabled}
      body={<AnswerBody view={view} state={state} controller={controller} submit={submit} />}
      actions={<AnswerSubmit view={view} submit={submit} />} />}
  </View>
}

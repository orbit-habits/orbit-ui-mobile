import { useState } from 'react'
import { Text, View } from 'react-native'
import { Answers } from '@/components/kit/answers'
import { PillButton } from '@/components/ui/pill-button'
import { useTranslation } from 'react-i18next'
import { formatQuestionNumber, type QuestionControlProps } from '@orbit/shared/chat'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

function QuestionScale({ question, answer, disabled, controller }: QuestionControlProps) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  if (question.type !== 'scale') return null
  return <View style={{ minWidth: 0, gap: 8 }}>
    <Answers oneLine label={question.prompt} options={[1, 2, 3, 4, 5].map(number => ({ value: String(number), label: String(number), disabled }))} value={answer?.number === undefined ? null : String(answer.number)} onChange={value => controller.setAnswer(question, { number: Number(value) })} />
    <View style={{ flexDirection: 'row', gap: 16 }}><Text style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 19, color: tokens.fg3 }}>{question.lowLabel}</Text><Text style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 19, textAlign: 'right', color: tokens.fg3 }}>{question.highLabel}</Text></View>
  </View>
}

/** Own words is a quiet word. It opens the line and the keyboard. */
export function OwnWords({ label, value, onChange, onSubmit, disabled }: Readonly<{ label: string; value: string; onChange: (value: string) => void; onSubmit?: () => void; disabled: boolean }>) {
  const [open, setOpen] = useState(value.length > 0)
  if (!open) return <PillButton variant="ghost" disabled={disabled} onPress={() => setOpen(true)}>{label}</PillButton>
  return <Input autoFocus label={label} value={value} onChange={onChange} onSubmit={onSubmit} disabled={disabled} maxLength={500} />
}

export function QuestionControls(props: QuestionControlProps) {
  const { question, answer, disabled, controller, words } = props
  const { i18n } = useTranslation()
  const numberLabel = (value: number) => formatQuestionNumber(value, i18n.language)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  if (question.type === 'scale') return <QuestionScale {...props} />
  if (question.type === 'slider') return <View style={{ minWidth: 0, gap: 8 }}>
    <Text style={{ fontSize: 14, lineHeight: 20, color: tokens.fg2 }}>{answer?.number === undefined ? `${numberLabel(question.min)} ${question.unit} / ${numberLabel(question.max)} ${question.unit}` : `${numberLabel(answer.number)} ${question.unit}`}</Text>
    <Slider label={question.prompt} min={question.min} max={question.max} step={question.step} value={answer?.number} valueText={`${numberLabel(answer?.number ?? question.min)} ${question.unit}`} disabled={disabled} onChange={number => controller.setAnswer(question, { number })} />
  </View>
  const choices = question.type === 'yesNo' ? [true, false].map(boolean => ({ id: String(boolean), label: boolean ? words.yes : words.no, recommended: false })) : question.options
  const multiple = question.type === 'multipleChoice'
  const selected = question.type === 'yesNo'
    ? (answer?.boolean === undefined ? null : String(answer.boolean))
    : multiple ? (answer?.selectedIds ?? []) : (answer?.selectedIds?.[0] ?? null)
  const press = (id: string) => question.type === 'yesNo' ? controller.setAnswer(question, { boolean: id === 'true' }) : controller.select(question, id)
  return <View style={{ minWidth: 0, gap: 16 }}>
    <Answers large label={question.prompt} multiple={multiple} options={choices.map(option => ({ value: option.id, label: option.label, hint: option.recommended ? words.recommended : undefined, disabled }))} value={selected} onChange={press} />
    {question.allowFreeText ? <OwnWords label={words.freeText} value={answer?.freeText ?? ''} onChange={value => controller.setFreeText(question, value)} disabled={disabled} /> : null}
  </View>
}

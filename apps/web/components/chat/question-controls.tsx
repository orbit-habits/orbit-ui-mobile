'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { formatQuestionNumber, type QuestionControlProps } from '@orbit/shared/chat'
import { Answers } from '@/components/kit/answers'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'

function QuestionScale({ question, answer, disabled, controller }: QuestionControlProps) {
  if (question.type !== 'scale') return null
  return <div className="grid min-w-0 gap-2">
    <Answers oneLine label={question.prompt} options={[1, 2, 3, 4, 5].map((number) => ({ value: String(number), label: String(number), disabled }))} value={answer?.number === undefined ? null : String(answer.number)} onChange={(value) => controller.setAnswer(question, { number: Number(value) })} />
    <div className="grid min-w-0 grid-cols-2 gap-4 text-[13px] text-[var(--fg-3)]"><span className="break-words">{question.lowLabel}</span><span className="break-words text-right">{question.highLabel}</span></div>
  </div>
}

/** Own words is a quiet word. It opens the line and the keyboard. */
export function OwnWords({ label, value, onChange, onSubmit, disabled }: Readonly<{ label: string; value: string; onChange: (value: string) => void; onSubmit?: () => void; disabled: boolean }>) {
  const [open, setOpen] = useState(value.length > 0)
  if (!open) return <button type="button" className="k-quiet" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>
  return <Input autoFocus label={label} value={value} onChange={onChange} onSubmit={onSubmit} disabled={disabled} maxLength={500} />
}

export function QuestionControls(props: QuestionControlProps) {
  const { question, answer, disabled, controller, words } = props
  const locale = useLocale()
  const numberLabel = (value: number) => formatQuestionNumber(value, locale)
  if (question.type === 'scale') return <QuestionScale {...props} />
  if (question.type === 'slider') return <div className="grid min-w-0 gap-2">
    <p className="cv-sub">{answer?.number === undefined ? `${numberLabel(question.min)} ${question.unit} / ${numberLabel(question.max)} ${question.unit}` : `${numberLabel(answer.number)} ${question.unit}`}</p>
    <Slider label={question.prompt} min={question.min} max={question.max} step={question.step} value={answer?.number} valueText={`${numberLabel(answer?.number ?? question.min)} ${question.unit}`} disabled={disabled} onChange={number => controller.setAnswer(question, { number })} />
  </div>
  const choices = question.type === 'yesNo' ? [true, false].map(boolean => ({ id: String(boolean), label: boolean ? words.yes : words.no, recommended: false })) : question.options
  const multiple = question.type === 'multipleChoice'
  const selected = question.type === 'yesNo'
    ? (answer?.boolean === undefined ? null : String(answer.boolean))
    : multiple ? (answer?.selectedIds ?? []) : (answer?.selectedIds?.[0] ?? null)
  const press = (id: string) => question.type === 'yesNo' ? controller.setAnswer(question, { boolean: id === 'true' }) : controller.select(question, id)
  return <div className="cv-q">
    <Answers large label={question.prompt} multiple={multiple} options={choices.map(option => ({ value: option.id, label: option.label, hint: option.recommended ? words.recommended : undefined, disabled }))} value={selected} onChange={press} />
    {question.allowFreeText ? <OwnWords label={words.freeText} value={answer?.freeText ?? ''} onChange={value => controller.setFreeText(question, value)} disabled={disabled} /> : null}
  </div>
}

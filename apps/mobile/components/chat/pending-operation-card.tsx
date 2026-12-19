import { StructuredPreviewField } from './structured-preview-field'
import { AstraOffer } from './astra-offer'
import { ApiKeyReveal } from '@/components/profile/api-key-create-flow'
import { type AstraOfferProps, buildPendingOperationCardLabels, PENDING_OPERATION_ITEM_SEARCH_THRESHOLD, PENDING_OPERATION_WEEKDAYS, type PendingOperationEditSheetProps } from '@orbit/shared/chat'
import { IconButton } from '@/components/ui/icon-button'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { getAccountDay, nowDate, toTime24 } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { PreviewItemTitle } from './preview-item-title'
import { ActionRow } from '@/components/ui/action-row'
import { TimeField } from '@/components/ui/time-field'
import { DateField } from '@/components/ui/date-field'
import { useTimeFormat } from '@/hooks/use-time-format'
import { SharedPendingOperationCard, type PendingOperationCardAdapterProps, type PendingOperationCardRenderers, type PendingOperationVerificationProps } from './shared-pending-operation-card'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, Text, View } from 'react-native'
import { usePendingOperationStepUpVerification } from '@/hooks/use-pending-operation-card-state'
import { BlockFrame } from '@/components/ui/block-frame'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { OtpInput } from '@/components/ui/otp-input'
import { Button } from '@/components/ui/pill-button'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { StepUp } from '@/components/ui/step-up'
import { Input } from '@/components/ui/input'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { Switch } from '@/components/ui/switch'
import { addPendingOperationListRow, changePendingOperationListRow, isPendingOperationEditableField, pendingOperationListRows, removePendingOperationListRow } from '@orbit/shared/hooks'
import { XCircle, X, Plus, RefreshCw, Pencil } from '@/components/ui/icons'
import { useAppTheme } from '@/lib/use-app-theme'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { createTokensV2 } from '@/lib/theme'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RadioRow } from '@/components/ui/select-check'
import { RadioGroup } from '@/components/ui/radio-group'
import { MAX_CHECKLIST_ITEMS, MAX_SCHEDULED_REMINDERS } from '@orbit/shared/validation'

function ListRowFields({ field, row, rowLabel, labels, busy, change }: Readonly<{
  field: string
  row: Record<string, unknown>
  rowLabel: string
  labels: PendingOperationEditSheetProps['labels']
  busy: boolean
  change: (key: string, value: string | boolean) => void
}>) {
  if (field === 'checklist_items') return <>
    <Input label={rowLabel} value={typeof row.text === 'string' ? row.text : ''} onChange={(next) => change('text', next)} disabled={busy} />
    <Switch label={`${rowLabel}: ${labels.checked}`} checked={row.is_checked === true} onChange={(next) => change('is_checked', next)} disabled={busy} />
  </>
  if (field === 'scheduled_reminders') return <>
    <RadioGroup accessibilityLabel={`${rowLabel}: ${labels.reminderWhen}`}>
    {busy ? <RadioRow label={labels.reminderSameDay} selected={row.when === 'same_day'} busy reason={labels.acting} /> : <RadioRow label={labels.reminderSameDay} selected={row.when === 'same_day'} onSelect={() => change('when', 'same_day')} />}
    {busy ? <RadioRow label={labels.reminderDayBefore} selected={row.when === 'day_before'} busy reason={labels.acting} /> : <RadioRow label={labels.reminderDayBefore} selected={row.when === 'day_before'} onSelect={() => change('when', 'day_before')} />}
    </RadioGroup>
    <TimeField label={`${rowLabel}: ${labels.reminderTime}`} value={toTime24(typeof row.time === 'string' ? row.time : '')} onChange={(next) => change('time', next)} disabled={busy} />
  </>
  return <Input label={rowLabel} value={typeof row.value === 'string' || typeof row.value === 'number' ? String(row.value) : ''} onChange={(next) => change('value', next)} disabled={busy} kind="number" />
}

function ListFieldEditor({ field, value, labels, busy, error, onChange }: Readonly<{
  field: string
  value: string
  labels: PendingOperationEditSheetProps['labels']
  busy: boolean
  error: string | undefined
  onChange: (value: string) => void
}>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const fieldLabel = labels.fieldLabels[field] ?? field
  const rows = pendingOperationListRows(value)
  const limit = field === 'checklist_items' ? MAX_CHECKLIST_ITEMS : field === 'scheduled_reminders' ? MAX_SCHEDULED_REMINDERS : undefined
  const atLimit = limit !== undefined && rows.length >= limit
  return <View style={{ gap: 12 }}>
    <Text style={{ color: tokens.fg1 }}>{fieldLabel}</Text>
    {error ? <Text accessibilityRole="alert" style={{ color: tokens.statusBadText }}>{labels.invalid}</Text> : null}
    {rows.map((entry, index) => {
      const row = typeof entry === 'object' && entry !== null ? entry as Record<string, unknown> : { value: entry }
      const rowLabel = `${fieldLabel} ${index + 1}`
      return <View key={`${field}-${index}`} style={{ gap: 8 }}>
        <View style={{ alignItems: 'flex-end' }}><RemoveItemButton label={`${labels.remove} ${rowLabel}`} disabled={busy} onClick={() => onChange(removePendingOperationListRow(value, index))} /></View>
        <ListRowFields field={field} row={row} rowLabel={rowLabel} labels={labels} busy={busy} change={(key, next) => onChange(changePendingOperationListRow(value, index, key, next))} />
      </View>
    })}
    <IconButton label={labels.addListRow} disabled={busy || atLimit} onClick={() => onChange(addPendingOperationListRow(value, field))}><Plus size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    {atLimit ? <Text style={{ color: tokens.fg2 }}>{field === 'checklist_items' ? labels.checklistLimit : labels.scheduledLimit}</Text> : null}
  </View>
}

function RemoveItemButton({ label, disabled, onClick }: Readonly<{ label: string; disabled: boolean; onClick: () => void }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <MotionPressable
    static accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onClick}
    style={({ pressed }) => ({ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden', backgroundColor: pressed ? tokens.bgHover : 'transparent' })}
  ><X accessible={false} color={tokens.fg2} size={20} strokeWidth={1.5} /></MotionPressable>
}

function PreviewDateField({ field, label, value, labels, busy, error, onChange }: Readonly<{
  field: string; label: string; value: string; labels: PendingOperationEditSheetProps['labels']
  busy: boolean; error: string | undefined; onChange: (value: string) => void
}>) {
  const [focusRequest, setFocusRequest] = useState(0)
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <View style={{ minWidth: 0, gap: 8 }}>
    <Text style={{ color: tokens.fg2, fontSize: 14, fontFamily: 'Geist_500Medium' }}>{label}</Text>
    <View style={{ minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      <View style={{ minWidth: 0, flex: 1 }}><DateField label={label} value={value} disabled={busy} focusRequest={focusRequest} onChange={onChange} /></View>
      {value && (field === 'end_date' || field === 'deadline') ? <View style={{ flexShrink: 0 }}><Button variant="ghost" iconOnly label={t(field === 'end_date' ? 'habits.form.removeEndDate' : 'goals.form.removeDeadline')} disabled={busy} onClick={() => { onChange(''); setFocusRequest(request => request + 1) }}><X size={20} accessible={false} /></Button></View> : null}
    </View>
    {error ? <Text accessibilityRole="alert" style={{ color: tokens.statusBadText }}>{labels.invalid}</Text> : null}
  </View>
}

function EditPendingOperationSheet({ item, items, draft, labels, busy, stale, error, onSelectItem, onChange, onClose, onSave, fieldRemovals }: Readonly<PendingOperationEditSheetProps>) {
  const { sheetRef, closeSheet } = useSheetHost()
  const [query, setQuery] = useState('')
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const editableItems = items.filter((entry) => entry.fields.some(isPendingOperationEditableField))
  const editableFields = item.fields.filter((field) => isPendingOperationEditableField(field)
    && !(item.placement?.selected === 'new_parent' && field.field === 'parent_habit_id'))
  const showSearch = editableItems.length > PENDING_OPERATION_ITEM_SEARCH_THRESHOLD
  useEffect(() => { if (stale) closeSheet(onClose, onClose) }, [stale, closeSheet, onClose])
  const save = async () => { if (await onSave()) closeSheet(onClose) }
  return <Sheet
    ref={sheetRef}
    title={`${labels.editTitle}: ${item.entityName}`}
    titleMode="typed"
    onClose={() => { if (!busy) onClose() }}
    actions={<ActionRow>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => closeSheet(onClose)}>{labels.cancel}</Button>
      <Button size="sm" disabled={busy} onClick={() => void save()}>{labels.save}</Button>
    </ActionRow>}
  >
    <View style={{ gap: 16 }}>
      {item.placement?.selected === 'checklist_item' ? <Text style={{ color: tokens.fg2 }}>{labels.placementChecklistNote}</Text> : null}
      {editableItems.length > 1 ? <View style={{ gap: 8 }}>{showSearch ? <Input label={labels.search} value={query} onChange={setQuery} disabled={busy} /> : null}<RadioGroup accessibilityLabel={labels.editTitle}>{editableItems.filter((entry) => !showSearch || entry.entityName.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map((entry) =>
        busy
          ? <RadioRow key={entry.itemId} label={entry.entityName} textMode="personal" selected={entry.itemId === item.itemId} busy reason={labels.acting} />
          : <RadioRow key={entry.itemId} label={entry.entityName} textMode="personal" selected={entry.itemId === item.itemId} onSelect={() => onSelectItem(entry.itemId)} />)}</RadioGroup></View> : null}
      {editableFields.map((field) => {
        const fieldName = field.field.split('/').at(-1)!
        const label = labels.fieldLabels[fieldName] ?? field.field
        const choices = item.fieldOptions?.find((entry) => entry.field === field.field && entry.field === 'parent_habit_id')
        if (choices) return <ParentChoice key={field.field} itemId={item.itemId} itemName={item.entityName} field={choices} labels={labels} disabled={busy}
          selectedValue={draft[field.field] === '' ? null : draft[field.field]} onSelect={(value) => { if (value === null || typeof value === 'string') onChange(field.field, value ?? '') }} />
        if (field.field === 'checklist_items' || field.field === 'reminder_times' || field.field === 'scheduled_reminders') return <ListFieldEditor key={field.field} field={field.field} value={draft[field.field] ?? '[]'} labels={labels} busy={busy} error={error} onChange={(value) => onChange(field.field, value)} />
        if (field.proposedValue !== null && typeof field.proposedValue === 'object' && fieldName !== 'days') return <StructuredPreviewField key={field.field} field={field.field} proposedValue={field.proposedValue} value={draft[field.field] ?? JSON.stringify(field.proposedValue)} labels={labels} busy={busy} error={error} onChange={value => onChange(field.field, value)} />
        if (field.valueType === 'boolean') return <Switch key={field.field} label={label} checked={draft[field.field] === 'true'} disabled={busy} onChange={(value) => onChange(field.field, String(value))} />
        if (fieldName === 'days') {
          const days = (draft[field.field] ?? '').split(',').map((day) => day.trim())
          return <View key={field.field} style={{ gap: 8 }}><Text style={{ color: tokens.fg1 }}>{label}</Text><WeekdayPicker label={label} days={days} scheduleLocked={busy} dayOptions={PENDING_OPERATION_WEEKDAYS.map(day => ({ value: day, label: labels.dayLabels[day]!, accessibleLabel: labels.dayLabels[day]! }))} onToggleDay={day => onChange(field.field, PENDING_OPERATION_WEEKDAYS.filter(name => name === day ? !days.includes(name) : days.includes(name)).join(', '))} /></View>
        }
        if (field.valueType === 'time') return <TimeField key={field.field} label={label} value={toTime24(draft[field.field])} onChange={(value) => onChange(field.field, value)} disabled={busy} error={error ? labels.invalid : undefined} />
        if (field.valueType === 'date') return <PreviewDateField key={field.field} field={fieldName} label={label} value={draft[field.field] ?? ''} labels={labels} busy={busy} error={error} onChange={value => onChange(field.field, value)} />
        return <Input
          key={field.field}
          label={label}
          value={draft[field.field] ?? ''}
          onChange={(value) => onChange(field.field, value)}
          disabled={busy}
          kind={field.valueType === 'number' ? 'number' : undefined}
          error={error ? labels.invalid : undefined}
        />
      }).map((editor, index) => {
        const field = editableFields[index]!
        const removal = fieldRemovals?.find(entry => entry.field === field.field)
        return removal ? <View key={field.field} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{editor}</View>
          <IconButton label={removal.label} disabled={removal.disabled} onClick={removal.onRemove}><X size={20} accessible={false} /></IconButton>
        </View> : editor
      })}
      {error && item.fields.every((field) => field.valueType === 'action' || field.valueType === 'boolean' || field.field === 'days') ? <Text accessibilityRole="alert" style={{ color: tokens.statusBadText }}>{labels.invalid}</Text> : null}
    </View>
  </Sheet>
}

function StepUpVerificationSheet({
  open,
  onClosed,
  pendingOperationId,
  prepared,
  onClose,
  onCompleted,
  onVerify,
}: Readonly<PendingOperationVerificationProps>) {
  const { t } = useTranslation()
  const { sheetRef, closeSheet } = useSheetHost()
  const openRef = useRef(open)
  useLayoutEffect(() => { openRef.current = open }, [open])
  useEffect(() => {
    if (!open) closeSheet(onClosed, onClosed)
  }, [open, onClosed, closeSheet])
  const completed: PendingOperationVerificationProps['onCompleted'] = (result) => {
    if (openRef.current) closeSheet(() => onCompleted(result), () => onCompleted(result))
  }
  const { code, error, setCode, verifying, verify } = usePendingOperationStepUpVerification({
    genericError: t('stepUp.genericError'),
    onCompleted: completed,
    onVerify,
    pendingOperationId,
    prepared,
  })

  return (
    <Sheet
      ref={sheetRef}
      title={t('stepUp.title')}
      onClose={open ? onClose : onClosed}
      actions={<ActionRow>
        <Button size="sm" variant="ghost" disabled={!open} onClick={() => { if (open) closeSheet() }}>{t('common.cancel')}</Button>
        <Button size="sm" loading={verifying} disabled={!open || code.length !== 6} onClick={() => { if (open) void verify() }}>{t('stepUp.confirm')}</Button>
      </ActionRow>}
    >
      <OtpInput label={t('stepUp.codeLabel')} value={code} onChange={setCode} error={error} hint={t('stepUp.codeHint')} disabled={verifying || !open} />
      <Text>{t('stepUp.neverShare')}</Text>
    </Sheet>
  )
}

function ParentChoice({ itemName, field, labels, disabled, onSelect, selectedValue, focusRequest, shouldFocus }: Readonly<Parameters<PendingOperationCardRenderers['parentChoice']>[0] & { selectedValue?: unknown }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const ownsFocus = useRef(false)
  return <View style={{ gap: SPACING.s8 }}>
    <Text style={{ color: tokens.fg2, fontFamily: 'Geist_400Regular', fontSize: 14 }}>{labels.fieldLabels.parent_habit_id}</Text>
    <RadioGroup focusRequest={focusRequest} shouldFocus={shouldFocus} accessibilityLabel={`${labels.fieldLabels.parent_habit_id}: ${itemName}`}>
      {field.options.map((option) => <RadioRow key={JSON.stringify(option.value)} wrapLabel textMode={option.value === null ? undefined : 'personal'}
        label={option.value === null ? labels.noParent : option.label} selected={selectedValue !== undefined && selectedValue === option.value}
        onFocus={() => { ownsFocus.current = true }} onBlur={() => { ownsFocus.current = false }}
        {...(disabled ? { busy: true as const, reason: labels.acting } : { onSelect: () => onSelect(option.value, () => ownsFocus.current) })} />)}
    </RadioGroup>
  </View>
}

function PlacementChoice({ itemName, placement, labels, disabled, busy, onSelect }: Readonly<Parameters<PendingOperationCardRenderers['placementChoice']>[0]>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const textStyle = { color: tokens.fg2, fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 14 * 1.55 }
  return <View style={{ minWidth: 0, gap: SPACING.s8 }}>
    <Text style={textStyle}>{labels.placementRecommendation(placement)}</Text>
    {placement.selected === 'checklist_item' ? <Text style={textStyle}>{labels.placementChecklistNote}</Text> : null}
    <RadioGroup accessibilityLabel={labels.placementGroup(itemName)}>
      {[placement.selected, ...placement.alternatives].sort((first, second) => first.localeCompare(second)).map((value) => <RadioRow key={value}
        label={labels.placementOption(value, placement.destinationName)} wrapLabel proposed textMode={value === 'new_parent' ? undefined : 'personal'}
        description={value === placement.recommended ? labels.placementRecommended : undefined}
        selected={value === placement.selected}
        {...(busy ? { busy: true as const, reason: labels.acting } : disabled ? { disabled: true as const, reasonScope: 'group' as const } : { onSelect: () => onSelect(value) })} />)}
    </RadioGroup>
  </View>
}

const pendingOperationRenderers = {
  apiKeyReveal: (key) => <ApiKeyReveal createdKey={{ key }} />,
  blockFrame: (props) => <BlockFrame {...props} items={props.items.map((item) => ({ ...item, meta: item.id === 'remaining' ? item.meta : undefined, label: typeof item.label === 'string' && item.id !== 'remaining' ? <PreviewItemTitle key={item.id} title={item.label} meta={item.meta} detail={item.detail} icon={item.icon} rename={item.rename} proposed={item.proposed} /> : item.label }))} />,
  button: ({ label, ...props }) => <PreviewButton label={label} {...props} />,
  confirmSheet: (props) => <ConfirmSheet {...props} />,
  stepUp: (props) => <View style={{ flexBasis: '100%', minWidth: 0 }}><StepUp {...props} /></View>,
  verification: (props) => <StepUpVerificationSheet {...props} />,
  editSheet: (props) => <EditPendingOperationSheet {...props} />,
  placementChoice: (props) => <PlacementChoice key={props.itemId} {...props} />,
  parentChoice: (props) => <ParentChoice key={props.itemId} {...props} />,
  removeItem: (label, disabled, onClick) => <RemoveItemButton label={label} disabled={disabled} onClick={onClick} />,
  notice: (message) => <PreviewNotice message={message} />,
  rejected: (message) => <RejectedPreview message={message} />,
} satisfies PendingOperationCardRenderers

function PreviewNotice({ message }: Readonly<{ message: string }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={{ color: tokens.fg2, fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 14 * 1.55 }}>{message}</Text>
}

function PreviewButton({ label, icon, variant, focusRequest, shouldFocus, ...props }: Readonly<import('@orbit/shared/chat').PendingOperationButtonSpec>) {
  const buttonRef = useRef<View>(null)
  const handledFocusRequest = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!focusRequest || props.disabled || handledFocusRequest.current === focusRequest) return
    handledFocusRequest.current = focusRequest
    if (shouldFocus && !shouldFocus()) return
    if (buttonRef.current) {
      buttonRef.current.setNativeProps({ hasTVPreferredFocus: true })
      AccessibilityInfo.sendAccessibilityEvent(buttonRef.current, 'focus')
    }
  }, [focusRequest, props.disabled, shouldFocus])
  if (icon) return <IconButton label={props.accessibleName ?? label} buttonRef={buttonRef} disabled={props.disabled} loading={props.loading} hint={props.hint} onClick={props.onClick}>{icon === 'refresh' ? <RefreshCw size={20} /> : icon === 'edit' ? <Pencil size={20} /> : <X size={20} />}</IconButton>
  return <Button buttonRef={buttonRef} size="sm" variant={variant} {...props}>{label}</Button>
}

function RejectedPreview({ message }: Readonly<{ message: string }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <View style={message ? { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: SPACING.s12, borderRadius: 12, backgroundColor: tokens.bgWell } : { position: 'absolute', height: 0, overflow: 'hidden' }}>
    {message ? <XCircle accessible={false} color={tokens.fg3} size={20} strokeWidth={1.5} /> : null}
    <Text testID="preview-rejection-status" accessibilityLiveRegion="polite" style={{ flex: message ? 1 : undefined, color: tokens.fg2, fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 14 * 1.55 }}>{message}</Text>
  </View>
}

export function PendingOperationCard({
  pendingOperation,
  onConfirmExecute,
  onRevise,
  onRefresh,
  onOpenTarget,
  onPrepareStepUp,
  onVerifyStepUp,
  focusTitleOnMount,
  savedState,
  onStateChange,
  onSendMessage,
  interaction,
}: Readonly<PendingOperationCardAdapterProps & Pick<AstraOfferProps, 'onSendMessage' | 'interaction'>>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const { profile } = useProfile()
  const today = getAccountDay(nowDate(), profile?.timeZone)

  return <SharedPendingOperationCard
    pendingOperation={pendingOperation}
    onConfirmExecute={onConfirmExecute}
    onRevise={onRevise}
    onRefresh={onRefresh}
    onOpenTarget={onOpenTarget}
    onPrepareStepUp={onPrepareStepUp}
    onVerifyStepUp={onVerifyStepUp}
    focusTitleOnMount={focusTitleOnMount}
    savedState={savedState}
    onStateChange={onStateChange}
    render={{ ...pendingOperationRenderers, offer: (action, unavailable) => <AstraOffer action={action} unavailable={unavailable} onSendMessage={onSendMessage} interaction={interaction} /> }}
    labels={(operation) => buildPendingOperationCardLabels(operation, t, displayTime, i18n.language, today)}
  />
}

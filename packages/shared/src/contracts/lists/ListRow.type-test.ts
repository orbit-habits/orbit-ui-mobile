import type { ListRowAction, ListRowProps } from './ListRow'

type IsExactWidth<T, U> =
  (<TValue>() => TValue extends T ? 1 : 2) extends <TValue>() => TValue extends U ? 1 : 2
    ? (<TValue>() => TValue extends U ? 1 : 2) extends <TValue>() => TValue extends T ? 1 : 2
      ? true
      : false
    : false
type Assert<T extends true> = T
type RequiredKeys<T> = { [TKey in keyof T]-?: object extends Pick<T, TKey> ? never : TKey }[keyof T]
type Fields<T> = { [TKey in keyof T]: T[TKey] }
type WritableFields<T> = { -readonly [TKey in keyof T]: T[TKey] }

type ReadOnlyVariant = Extract<ListRowProps, { readOnly: true }>
type ActionVariant = Extract<ListRowProps, { readOnly?: false }>
type ExpectedKeys =
  | 'icon' | 'textMode' | 'valueHidden' | 'valueTextMode' | 'personalExpanded' | 'title'
  | 'wrapTitle' | 'accessibilityLabel' | 'expanded' | 'controls' | 'description' | 'wrapDescription'
  | 'value' | 'wrapValue' | 'trailing' | 'danger' | 'chevron' | 'href'
  | 'onClick' | 'disabled' | 'placement' | 'toggle' | 'compact' | 'readOnly' | 'action'

type Accepts<
  Actual extends Expected & Record<Exclude<keyof Actual, keyof Expected>, never>,
  Expected,
> = Actual

type BadgeValue = Accepts<{ title: 'Reminder'; value: React.ReactElement }, ListRowProps>

type Value = Accepts<{ title: 'Reminder'; value: '08:00' }, ListRowProps>
type ReadOnly = Accepts<{ title: 'Start date'; readOnly: true }, ListRowProps>
type Action = Accepts<{
  title: 'Template'
  action: { icon: 'trash'; label: 'Delete template'; onPress: () => void }
}, ListRowProps>

// @ts-expect-error a read-only row renders no control
type ReadOnlyAction = Accepts<{
  title: 'Start date'
  readOnly: true
  action: { icon: 'trash'; label: 'Delete'; onPress: () => void }
}, ListRowProps>
// @ts-expect-error an icon action requires an accessible label
type UnlabelledAction = Accepts<{ icon: 'trash'; onPress: () => void }, ListRowAction>
// @ts-expect-error values require text or a React element
type NodeValue = Accepts<{ title: 'Reminder'; value: { type: 'badge' } }, ListRowProps>

export type ListRowTypeAssertionsWidthAssertions = [
  Assert<IsExactWidth<keyof ReadOnlyVariant, ExpectedKeys>>,
  Assert<IsExactWidth<keyof ActionVariant, ExpectedKeys>>,
  Assert<IsExactWidth<Omit<ReadOnlyVariant, 'readOnly' | 'action'>, Omit<ActionVariant, 'readOnly' | 'action'>>>,
  Assert<IsExactWidth<RequiredKeys<ReadOnlyVariant>, 'title' | 'readOnly'>>,
  Assert<IsExactWidth<RequiredKeys<ActionVariant>, 'title'>>,
  Assert<IsExactWidth<Fields<ReadOnlyVariant>, WritableFields<ReadOnlyVariant>>>,
  Assert<IsExactWidth<Fields<ActionVariant>, WritableFields<ActionVariant>>>,
  Assert<IsExactWidth<Pick<ReadOnlyVariant, 'readOnly' | 'action'>, { readOnly: true; action?: never }>>,
  Assert<IsExactWidth<Pick<ActionVariant, 'readOnly' | 'action'>, { readOnly?: false; action?: ListRowAction }>>,
  Assert<IsExactWidth<ListRowProps['textMode'], 'label' | 'personal' | undefined>>,
  Assert<IsExactWidth<ListRowProps['valueHidden'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['valueTextMode'], 'personal' | undefined>>,
  Assert<IsExactWidth<ListRowProps['personalExpanded'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['placement'], 'column' | 'field' | undefined>>,
  Assert<IsExactWidth<ListRowProps['toggle'], { checked: boolean; onChange: (checked: boolean) => void; pending?: boolean } | undefined>>,
  Assert<IsExactWidth<ListRowAction['icon'], string>>,
  Assert<IsExactWidth<ListRowAction['label'], string>>,
  Assert<IsExactWidth<ListRowAction['onPress'], () => void>>,
  Assert<IsExactWidth<ListRowAction['danger'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['icon'], React.ReactNode>>,
  Assert<IsExactWidth<ListRowProps['title'], string>>,
  Assert<IsExactWidth<ListRowProps['wrapTitle'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['accessibilityLabel'], string | undefined>>,
  Assert<IsExactWidth<ListRowProps['expanded'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['controls'], string | undefined>>,
  Assert<IsExactWidth<ListRowProps['description'], string | undefined>>,
  Assert<IsExactWidth<ListRowProps['wrapDescription'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['value'], string | React.ReactElement | undefined>>,
  Assert<IsExactWidth<ListRowProps['wrapValue'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['trailing'], React.ReactNode>>,
  Assert<IsExactWidth<ListRowProps['danger'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['chevron'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['href'], string | undefined>>,
  Assert<IsExactWidth<ListRowProps['onClick'], (() => void) | undefined>>,
  Assert<IsExactWidth<ListRowProps['disabled'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['compact'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['readOnly'], boolean | undefined>>,
  Assert<IsExactWidth<ListRowProps['action'], ListRowAction | undefined>>,
]

export type ListRowTypeAssertions =
  | Value
  | BadgeValue
  | ReadOnly
  | Action
  | ReadOnlyAction
  | UnlabelledAction
  | NodeValue

import type { SkeletonProps } from './Skeleton'

type Keys<T> = T extends unknown ? keyof T : never
type IsExact<T, U> = T extends U ? Exclude<keyof T, Keys<U>> extends never ? true : false : false
type IsExactWidth<T, U> =
  (<TValue>() => TValue extends T ? 1 : 2) extends <TValue>() => TValue extends U ? 1 : 2
    ? (<TValue>() => TValue extends U ? 1 : 2) extends <TValue>() => TValue extends T ? 1 : 2
      ? true
      : false
    : false
type Assert<T extends true> = T

type RowVariant = Extract<SkeletonProps, { rows?: never; label: string; grouped?: never }>
type SettingsVariant = Extract<SkeletonProps, { variant: 'settings'; label: string; grouped?: never }>
type ExpectedRowVariant = {
  variant: 'habit-row' | 'fill'
  label: string
  grouped?: never
  rows?: never
}
type ExpectedSettingsVariant = {
  variant: 'settings'
  label: string
  grouped?: never
  rows?: number
}

export type SkeletonTypeContract = [
  Assert<IsExactWidth<RowVariant, ExpectedRowVariant>>,
  Assert<IsExactWidth<SettingsVariant, ExpectedSettingsVariant>>,
  Assert<IsExactWidth<SkeletonProps['variant'], ExpectedRowVariant['variant'] | 'settings'>>,
  Assert<IsExactWidth<SkeletonProps['label'], string | undefined>>,
  Assert<IsExactWidth<SkeletonProps['grouped'], true | undefined>>,
  Assert<IsExactWidth<SkeletonProps['rows'], number | undefined>>,
  Assert<IsExact<{ variant: 'habit-row'; label: 'Loading habits' }, SkeletonProps>>,
  Assert<IsExact<{ variant: 'settings'; label: 'Loading settings' }, SkeletonProps>>,
  Assert<IsExact<{ variant: 'settings'; label: 'Loading settings'; rows: 8 }, SkeletonProps>>,
  Assert<IsExact<{ variant: 'habit-row'; grouped: true }, SkeletonProps>>,
  // @ts-expect-error a skeleton is named or grouped, never both
  Assert<IsExact<{ variant: 'habit-row'; label: 'Loading habits'; grouped: true }, SkeletonProps>>,
  // @ts-expect-error every skeleton is either named or grouped
  Assert<IsExact<{ variant: 'settings' }, SkeletonProps>>,
  // @ts-expect-error variant is a closed set
  Assert<IsExact<{ variant: 'card'; label: 'Loading' }, SkeletonProps>>,
  // @ts-expect-error skeletons cannot opt into a shimmer
  Assert<IsExact<{ variant: 'settings'; label: 'Loading'; shimmer: true }, SkeletonProps>>,
  // @ts-expect-error skeletons cannot select another animation
  Assert<IsExact<{ variant: 'settings'; label: 'Loading'; animation: 'sweep' }, SkeletonProps>>,
  // @ts-expect-error skeletons cannot select a duration
  Assert<IsExact<{ variant: 'settings'; label: 'Loading'; duration: 1000 }, SkeletonProps>>,
  // @ts-expect-error non-settings row variants reject rows
  Assert<IsExact<{ variant: 'habit-row'; label: 'Loading'; rows: 2 }, SkeletonProps>>,
]

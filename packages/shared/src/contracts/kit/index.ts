import type { PaperTone } from '../../theme/papers'
import type { DayCircleState } from '../../utils/day-circle'
import type { EnterKeyHint } from '../forms/Input'

/** The shared UI kit contracts. Web and phone have the same parts with the same props. */
export interface PaperProps {
  tone: PaperTone
  children: React.ReactNode
}

/** A large title of one or two even lines. The second line has the accent. A "|" in the text sets the break. */
export interface BigTitleProps {
  children: string
  /** The largest size. The title gets smaller until each line fits. */
  max?: number
  /** `2` for a title inside a screen that already has its main heading. */
  level?: 1 | 2
  /** The second line keeps the ink, for a title that is a name. */
  plain?: boolean
}

export interface TextProps {
  children: React.ReactNode
}

/** The ways on: one main button with the width of its word, at the left, and the other ways as plain text on the same line. */
export interface WaysProps {
  children: React.ReactNode
}

/** The way to the next step of a flow: an arrow at the right end of the ways. */
export interface NextWayProps {
  label: string
  onNext: () => void
  loading?: boolean
  disabled?: boolean
  hint?: string
}

/** The way to try again of a screen or a part that did not load. */
export interface RetryWayProps {
  label: string
  loading?: boolean
  focusableWhenLoading?: boolean
  disabled?: boolean
  onRetry?: () => void
}

/** The desk: the opposite paper, with the answers for the word that is in change. At the bottom on a phone, at the right in a window. */
export interface DeskProps {
  /** A short note above the answers. */
  note?: string
  ways?: React.ReactNode
  children?: React.ReactNode
}

/**
 * The sentence. Its children are texts, `SentenceWord` and `SentenceQuestion`. It holds only what the person already
 * said, it is correct at each step, and it ends with a full stop. A long one gets smaller on a small phone.
 */
export interface SentenceProps {
  children: React.ReactNode
}

export interface SentenceWordProps {
  children: string
  /** The name for a screen reader, for example "Change the days: every Monday". */
  label: string
  /** This word is in change: its answers are on the desk. */
  active?: boolean
  /** The word is an offer that the person did not take yet. */
  offer?: boolean
  /** The part of the sentence that the word holds (what, when, time, duration, remind). The web puts it in `data-part`. */
  part?: string
  /** The full stop or the comma that stays with the word. */
  end?: string
  disabled?: boolean
  onPress: () => void
}

/** The one question of now, below what the person already said. */
export interface SentenceQuestionProps {
  children: string
}

export interface AnswerOption<Value extends string = string> {
  value: Value
  label: string
  /** A small fact next to the word, such as the day of the month. */
  hint?: string
  /** A colour that marks the word, such as the colour of a tag. */
  swatch?: string
  /** An emoji that stands before the word. */
  emoji?: string
  disabled?: boolean
}

/** One choice of a list that needs a fact of its own: the words, the fact below them and a circle at the end. */
export interface ChoiceRowProps {
  label: string
  note?: string
  selected: boolean
  /** The person can choose more than one row. */
  multiple?: boolean
  /** The label is a text that a person wrote. */
  personal?: boolean
  /** The mark of a habit, before the words. */
  mark?: React.ReactNode
  disabled?: boolean
  onSelect: () => void
}

/** The emoji of a habit, or the first letter of its name in a quiet circle. Each app adds its own sizes. */
export interface HabitMarkProps {
  emoji?: string | null
  title: string
}

export interface PickListItem { id: string; title: string; note?: string; emoji?: string | null }

/** Things of the account to choose from: many can be on. `full` means that the choice holds no more. */
export interface PickListProps {
  label: string
  /** The things are habits, so each row starts with its mark. */
  habits?: boolean
  items: readonly PickListItem[]
  selected: ReadonlySet<string>
  full: boolean
  searchLabel: string
  searchMiss: string
  onToggle: (id: string) => void
}

/** A line that adds one more line to a list. It looks like an empty field and opens a real one. */
export interface AddLineProps {
  label: string
  disabled?: boolean
  onAdd: () => void
}

/** Answers. Each one is a pill, and the chosen one is filled. One is chosen, or many with `multiple`. */
export interface AnswersProps<Value extends string = string> {
  label: string
  options: readonly AnswerOption<Value>[]
  value: Value | readonly Value[] | null
  multiple?: boolean
  /** Short pills that stay on one line when they fit, and wrap to the next line when they do not. */
  oneLine?: boolean
  /** Large pills, as on the desk of a question. */
  large?: boolean
  /** The person must choose one before the screen can go on. A screen reader hears it on the group. */
  required?: boolean
  /** `via` is `arrow` when a move key chose it: the choice follows the focus, and the screen must not take the focus away. */
  onChange: (value: Value, via?: 'arrow') => void
}

/** A tool pill: a secondary action with its icon and one or two words. */
export interface ToolPillProps {
  icon?: React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>
  trailing?: React.ReactNode
  onPress: () => void
  disabled?: boolean
  /** The name for a screen reader, when the words are not enough. */
  name?: string
  /** The pill opens a dialog. */
  popup?: boolean
  /** Set for a pill that opens a part of the screen in place: a press on an open one closes it. */
  expanded?: boolean
  /** The words are a guess of Orbit, and not yet the choice of the person. */
  proposed?: boolean
  /** A sentence for a screen reader, read after the name: the reason that the value is a guess. */
  hint?: string
}

/** One door of the options: an icon over one or two words. */
export interface OptionTile<Id extends string = string> {
  id: Id
  label: string
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>
  /** What the option holds now, for a screen reader. A tile with a value has a mark. */
  value?: string
}

/** A grid of icons. Each tile opens the screen of one option. */
export interface OptionGridProps<Id extends string = string> {
  label: string
  options: readonly OptionTile<Id>[]
  onOpen: (id: Id) => void
}

/** A number that a person types: the text as typed, and a name for the field. */
export interface NumberStepperTyping {
  text: string
  label: string
  /** The number is a count, so the keyboard shows no decimal mark. */
  whole?: boolean
  onText: (text: string) => void
  onSubmit?: () => void
  /** The wrong value of the number, said below it and tied to it. */
  error?: string
  /** The focus moves to the number each time this changes. */
  focusRequest?: number
  enterKeyHint?: EnterKeyHint
}

export interface NumberStepperProps {
  value: number
  min?: number
  max?: number
  /** The word next to the number, already in the right number. */
  unit?: string
  lessLabel: string
  moreLabel: string
  /** The number becomes a field that takes typing. */
  typing?: NumberStepperTyping
  onChange: (value: number) => void
}

/** The hours of one day in one line. Orbit stands on the chosen one. The value is HH:mm. */
export interface HourRulerProps {
  value: string
  label: string
  uses12HourClock: boolean
  formatTime: (value: string) => string
  onChange: (value: string) => void
}

/** A band crosses the full width of the screen: a change that waits for a yes, or the one thing that waits. */
export interface BandProps {
  note?: React.ReactNode
  title?: string
  /** The old value, struck out above the new one. */
  before?: string
  children?: React.ReactNode
  /** The two answers. */
  ways?: React.ReactNode
  onPress?: () => void
}

export interface DayCircleProps {
  days: readonly DayCircleState[]
  size?: number
  label: string
  /** What stands in the center. */
  children?: React.ReactNode
}

export interface FactProps {
  value: string
  label: string
  /** The value of the last visit. The number rolls up from it when it differs. */
  from?: string
}

/** The round check of a habit. `front` is the large orange one of the habit in front. */
export interface HabitCheckProps {
  checked: boolean
  label: string
  front?: boolean
  small?: boolean
  /** A habit to avoid: a plus while it is open, and an X after the slip. */
  slip?: boolean
  disabled?: boolean
  /** With no press the check is a mark that only says "done". */
  onPress?: () => void
}

/** The dots of the sub-habits of a closed habit. */
export interface PartDotsProps {
  done: number
  total: number
}

/** One fact of the quiet line of a habit on the dial. */
export interface DialFact {
  kind: 'late' | 'slip' | 'clean' | 'time' | 'checklist' | 'next' | 'description'
  text: string
  /** The words for a screen reader, when the text alone does not say it. */
  spoken?: string
}

/** One place of the day: what the turn needs to know about each habit, however many the day has. */
export interface DialMoon {
  id: string
  /** How many habits this one stands inside. Each level has its own orbit, and 0 is the ring of the day. */
  depth?: number
  /** A step to take and not a habit: a point in place of the emoji. */
  step?: boolean
}

/** What the dial shows of a habit. Only the habits near the front have it. */
export interface DialHabit extends DialMoon {
  /** Empty for a habit with no emoji: the dial shows the first letter of its name. */
  emoji: string
  title: string
  /** The one line below the name. `buildDialFacts` makes it. */
  facts?: readonly DialFact[]
  /** The name for a screen reader: the title with each fact. */
  spoken?: string
  /** The object of the film that this habit shows in front, if it has one. */
  object?: SceneObject
  done: boolean
  /** A habit to avoid: its check logs a slip. */
  slip?: boolean
  /** The sub-habits, as dots while they are closed. */
  parts?: PartDotsProps & { label: string }
  /** Set for a habit with sub-habits: a tap on it in front opens or closes them. */
  expanded?: boolean
  /** The person can log it. */
  loggable?: boolean
}

export type SceneObject = 'clock' | 'bottle' | 'glass' | 'shoe' | 'book' | 'house' | 'plant'

/** The day turns round Orbit. A drag, a wheel, an arrow key or a tap on a habit brings it to the front. */
export interface DayDialProps {
  /** Every place of the day, in order. */
  habits: readonly DialMoon[]
  /** The words and the marks of one habit. The dial asks only for the habits that it draws. */
  habitOf: (id: string) => DialHabit | undefined
  front: string | null
  onFront: (id: string) => void
  onOpen: (id: string) => void
  onToggleParts: (id: string) => void
  onCheck: (id: string) => void
  /** The round icon buttons below the habit in front. `name` or `label` names each one for a screen reader and for a tooltip. */
  actions?: (id: string) => readonly DialAction[]
  checkLabel: (id: string) => string
  label: string
}

export interface DialAction {
  id: string
  label: string
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>
  onPress?: () => void
  /** The button opens the menu that stands around the dial on the web: a press opens it, and the next press closes it. */
  opensMenu?: boolean
}

export type SceneActName =
  | 'perch' | 'thing' | 'guide' | 'prize' | 'onTitle' | 'walk' | 'dial' | 'center' | 'home' | 'things' | 'system' | 'hello' | 'line' | 'lift' | 'beside' | 'alarm'
  | (string & {})

/** What Orbit does on a screen. The names and the options are the ones of `packages/scene`. */
export interface SceneSpec {
  act: SceneActName
  /** `options.with` holds more specs that play at the same time, such as one object over each answer. */
  options?: Readonly<Record<string, unknown>>
  /** Orbit is on a part that has the opposite paper, such as the desk. */
  flip?: boolean
  /** The habit in front of the day, by its place. The ring follows each change in its direction, from its angle and speed of that moment, and starts nothing again. */
  front?: number
  /** One object or null for each habit of the day. */
  objects?: readonly (SceneObject | null)[]
}

/** The top of a page that opens from another one, or of a tab: its views at the left and its tools at the right. */
export interface TopBarProps {
  onBack?: () => void
  backLabel?: string
  /** An X at the left in place of the arrow, for a selection. */
  onClose?: () => void
  closeLabel?: string
  /** The views of a tab, or nothing. */
  views?: React.ReactNode
  /** One short line in place of the views, such as the count of a selection. */
  title?: string
  /** The name of the page, which shows here once the big title went under the bar. See `PassedName`. */
  name?: React.ReactNode
  tools?: React.ReactNode
}

/** The top of a flow: the way back, a point for each step and the way out. */
export interface FlowTopProps {
  position: number
  total: number
  progressLabel: string
  onBack?: () => void
  backLabel: string
  onClose?: () => void
  closeLabel: string
}

export interface ScreenBaseProps {
  /** Web: the name of a root page. It is the first heading of the page, and only a screen reader reads it. */
  name?: string
  /** The top line: the way back, the views or the tools. */
  top?: React.ReactNode
  scene?: SceneSpec
  /** A tap on Orbit opens the conversation. */
  talk?: boolean
}

/** One idea: a scene, its words near the thumb and the ways on. In a window the words are at the left and the scene at the right. */
export interface MomentScreenProps extends ScreenBaseProps {
  /** One large number or word above the title, such as the days of a streak. */
  figure?: string
  /** The title or the line already says the figure: a screen reader skips it, so that it hears the count one time. */
  figureHidden?: boolean
  title: string
  line?: React.ReactNode
  children?: React.ReactNode
  ways?: React.ReactNode
  /** In a window, a column in the scene area at the right, such as the prices of the plans. The screen puts it in `children` and `ways` below 1024. */
  side?: React.ReactNode
  paper?: PaperTone
  max?: number
  /** `false`: the tab bar leaves while this moment is open, as it does for a flow. The drawing of the moment has no bar. */
  bar?: boolean
  /** A screen reader reads the title and the line when the screen opens: `status` for a result, such as a message that was sent, and `alert` for a page that did not open. */
  announce?: 'status' | 'alert'
}

/** A sentence and its desk. In a window the sentence is in the middle and the desk is at the right. */
export interface SentenceScreenProps extends ScreenBaseProps {
  /** The first question of a flow has no sentence yet, so it is a title. */
  title?: string
  sentence?: React.ReactNode
  desk: React.ReactNode
  /** `false`: the tab bar leaves while this screen is open, as in the drawing of a picker with its answers on the desk. */
  bar?: boolean
}

/** A page that scrolls. `head` stays above the scroll. In a window `side` is a column at the right. */
export interface PageScreenProps extends ScreenBaseProps {
  title?: string
  head?: React.ReactNode
  children: React.ReactNode
  side?: React.ReactNode
  /** What stays at the bottom, such as a composer. */
  dock?: React.ReactNode
  /** The children fill the page and do not scroll, such as the day. */
  fill?: boolean
  /** The page scrolls back to its top when this value changes, such as the shown view of a calendar. */
  scrollKey?: string
}

/**
 * The page while its data loads: the same places as the ready page. Every shape of the app beats together, a line at a
 * time, from the place of Orbit. The create button and the tools belong to the page, so they come with it.
 */
/** `pick` is the list of Today and of a selection: Orbit above the rows, each with its round control at the left. */
export type PageSkeletonShape = 'day' | 'list' | 'pick' | 'month' | 'sun' | 'habit' | 'flow' | 'settings' | 'talk' | 'words' | 'plans' | 'sentence' | 'goals' | 'medals' | 'streak' | 'hours' | 'week' | 'range'

export interface PageSkeletonProps {
  shape: PageSkeletonShape
  label: string
  /** Web: the name of a root page, as on the ready page. */
  name?: string
  /** The number of rows, and of weeks in the month shape. */
  rows?: number
  /** The real top line of the page, so that only the content waits. Without it, a detail page has the way back and the others have an empty line. */
  top?: React.ReactNode
  /** The month shape: the letters of the weekdays, which need no data. */
  weekdays?: readonly string[]
  /** Where Orbit stands while the page waits. The day shape has the dial of the ready day by default; `null` takes Orbit away. */
  scene?: SceneSpec | null
}

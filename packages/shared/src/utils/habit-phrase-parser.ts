import type { SupportedLocale } from '../types/profile'
import { MAX_HABIT_INTERVAL_WEEKS } from '../types/habit'
import { isHabitMonthDay, normalizeHabitMonthDays } from './month-days'

export type HabitPhraseCadence = 'daily' | 'fixed' | 'flexible' | 'monthly' | 'yearly'
export type HabitPhraseTokenKind = 'daily' | 'weekday' | 'count' | 'time' | 'interval' | 'monthDay' | 'yearDay'

export interface HabitPhraseToken { start: number; end: number; kind: HabitPhraseTokenKind }
/** A range of the phrase, by character, with no kind. */
export type HabitPhraseSpan = Pick<HabitPhraseToken, 'start' | 'end'>
/** A date of the year, with no year: month 1 to 12 and its day. */
export interface HabitPhraseYearDay { month: number; day: number }
export interface HabitPhraseRead {
  cadence: HabitPhraseCadence | null
  days: string[]
  monthDays: number[]
  /** The date of a yearly repeat ("todo dia 30 de janeiro", "every January 30"). Set only when the cadence is yearly. */
  yearDay?: HabitPhraseYearDay | null
  frequencyQuantity: number | null
  intervalWeeks: number | null
  dueTime: string | null
  consumed: HabitPhraseToken[]
  /** Words that look like a day but that the read refused, such as "segunda via" or "última sexta do mês". No date comes from them. */
  held?: HabitPhraseSpan[]
  /** The hours of the phrase after the first one. A habit has one time, so the first one fills it and the name loses all of them. */
  otherTimes?: string[]
  /** The hour is 1 to 6 with no part of the day ("at 3"), so the person confirms it on the time step. */
  timeUnsure?: boolean
}
/** How the phrase reads a weekday with no repeat word. A step where the type is already a habit reads it as a repeat. */
export interface HabitPhraseReadOptions {
  loneWeekdayRepeats?: boolean
  /** A step with no start date (the first steps) leaves a yearly date unread. */
  noYearDay?: boolean
}
export interface HabitPhraseSegment { text: string; consumed: boolean }

interface NormalizedPhrase { text: string; originalStarts: number[]; originalEnds: number[] }
interface LocalePatterns {
  weekdays: Array<{ day: string; pattern: RegExp; withNeighbor?: boolean }>
  dayGroups: Array<{ days: readonly string[]; pattern: RegExp }>
  daily: RegExp
  count: RegExp
  interval: RegExp
  weeklySuffix: RegExp
  monthDays: RegExp[]
  yearDays: RegExp[]
  months: readonly string[]
  times: RegExp[]
  noon: RegExp
  isNoonOffset: (before: string, after: string) => boolean
  numberWords: Readonly<Record<string, number>>
  isOrdinal?: (text: string, match: RegExpExecArray) => boolean
  plural: RegExp
}

const PORTUGUESE_NUMBERS: Readonly<Record<string, number>> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7,
  oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20,
}
const ENGLISH_NUMBERS: Readonly<Record<string, number>> = {
  one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
}
const PT_NUMBER = String.raw`(?:\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte)`
const EN_NUMBER = String.raw`(?:\d{1,3}|one|once|two|twice|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)`

const PT_MONTH_DAY = String.raw`\d{1,2}(?![\d:h])`
const PT_MONTH_DAY_LIST = String.raw`${PT_MONTH_DAY}(?:(?:\s*,\s*(?:e\s+)?|\s+e\s+)(?:(?:o\s+)?dia\s+)?${PT_MONTH_DAY})*`
const PT_MONTH_SUFFIX = String.raw`\s+(?:de cada|de todo|do|todo|a cada|cada)\s+mes`
const MONTH_DAY_LIST_END = String.raw`(?=\s*(?:[,.;!?…]|$|a partir\b|comecando\b|from\b|starting\b))`
// WHY: "todo dia 30 pagar conta" names a day of the month before the name. A count unit, a plural noun or "de" after the number ("todo dia 30 minutos", "todo dia 2 copos", "todo dia 30 de janeiro") keeps the number in the name, and so does a 1 before a word that is not a verb ("todo dia 1 capítulo"). https://github.com/orbit-habits/orbit-tickets/issues/3195
const PT_MONTH_DAY_BEFORE_NAME = String.raw`(?=\s+[a-z])(?!\s+(?:(?:minutos?|mins?|segundos?|kms?|quilometros?|metros?|kgs?|quilos?|gramas?|litros?|ml|paginas?|pags?|reais|copos?|calorias?|kcal|passos?|series?|repeticoes|horas?|hrs?|hs|h|vez|d[aeo]s?|mes|meses|semanas?|anos?)\b|[a-z]*s\b))(?:(?<!(?<!\d)0?1)|(?=\s+[a-z]*(?:ar|er|ir|or)\b))`
const EN_MONTH_DAY = String.raw`\d{1,2}(?:st|nd|rd|th)`
const EN_MONTH_DAY_BEFORE_NAME = String.raw`(?=\s+[a-z])(?!\s+(?:days?|weeks?|months?|years?|times?|hours?|minutes?|of)\b)`
const EN_MONTH_DAY_LIST = String.raw`${EN_MONTH_DAY}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)(?:the\s+)?${EN_MONTH_DAY})*`

const PT_MONTHS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'] as const
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'] as const
// WHY: a repeat word before a day and a month ("todo dia 30 de janeiro", "every January 30") names one date of each year, not each day or each month. https://github.com/orbit-habits/orbit-tickets/issues/3221
const PT_YEAR_DAY = String.raw`\d{1,2}\s+de\s+(?:${PT_MONTHS.join('|')})\b`
const PT_YEARLY = String.raw`(?:todo ano|todos os anos|a cada ano|cada ano|anualmente|uma vez por ano|1 vez por ano|1x por ano)\b`
const EN_DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`
const EN_MONTH = `(?:${EN_MONTHS.join('|')})`
const EN_YEAR_DAY = String.raw`(?:${EN_MONTH}\s+${EN_DAY}|(?:the\s+)?${EN_DAY}(?:\s+of)?\s+${EN_MONTH})\b`
const EN_YEARLY = String.raw`(?:every year|each year|yearly|annually|once a year)\b`

const PT_HOUR_UNIT = '(?:horas?|hrs?|hs|h)'
const PT_DAY_PART_CONNECTOR = '(?:d[ae]|pela|a)'
const PT_PERIOD_WORD = 'manha|tarde|noite|madrugada'
const PT_DAY_PART = String.raw`(?:\s+${PT_HOUR_UNIT}\b)?(?:\s+${PT_DAY_PART_CONNECTOR}\s+(${PT_PERIOD_WORD})\b)?`
const EN_DAY_PART = String.raw`(?:\s+o['\u2019]?clock\b)?(?:\s+((?:in the|at|of the) (?:morning|afternoon|evening|night))\b)?`
const EN_MERIDIEM_WORD = String.raw`(a\.m\.?|p\.m\.?|am|pm)`
const EN_MERIDIEM = String.raw`(?:\s*${EN_MERIDIEM_WORD})?${EN_DAY_PART}`
const EN_MERIDIEM_END = String.raw`(?:\b|(?<=\.))`
type DayPeriod = 'morning' | 'afternoon' | 'evening' | 'night' | 'dawn'
const DAY_PERIODS: Readonly<Record<string, DayPeriod>> = {
  manha: 'morning', tarde: 'afternoon', noite: 'night', madrugada: 'dawn',
  morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night',
}
const PERIOD_OF_DAILY_WORD: Readonly<Record<string, DayPeriod>> = {
  'toda manha': 'morning', 'toda tarde': 'afternoon', 'toda noite': 'night', 'toda madrugada': 'dawn',
  'every morning': 'morning', 'every afternoon': 'afternoon', 'every evening': 'evening', 'every night': 'night',
}
const PT_OFFSET_WORDS = new Set(['quarto', 'hora', 'horas', 'minuto', 'minutos', 'cinco', 'dez', 'quinze', 'vinte', 'trinta', 'quarenta', 'cinquenta'])
const PT_MINUTE_UNIT = '(?:minutos?|mins?)'
const PT_OTHER_MEASURE_UNIT = '(?:segundos|kms?|quilometros?|metros?|kgs?|quilos?|gramas?|litros?|ml|paginas?|pags?|reais|copos?|calorias?|kcal|passos|series|repeticoes)'
const PT_MEASURE_UNIT = `(?:${PT_MINUTE_UNIT}|${PT_OTHER_MEASURE_UNIT})`
const PT_COUNT_UNIT_AHEAD = String.raw`(?!\s*(?:vez|vezes|x)\b)`
function ptOffsetTail(minuteNumber: string): string {
  return String.raw`\s+(?:e|menos)\s+(?:${minuteNumber}|um\s+quarto\b|meia\s+hora\b|(?:${[...PT_OFFSET_WORDS].join('|')})\b)${PT_COUNT_UNIT_AHEAD}(?!\s+${PT_OTHER_MEASURE_UNIT}\b)`
}
const PT_NOON_OFFSET_TAIL = ptOffsetTail(String.raw`\d{1,2}(?![\w:])`)
const PT_MINUTE_TAIL_START = new RegExp(`^${PT_NOON_OFFSET_TAIL}`, 'u')
const PT_RANGE_HOUR = String.raw`(?:[01]?\d|2[0-3])`
const PT_RANGE_END_WITHOUT_OWN_UNIT = String.raw`\b(?![:\dh]|[.,]\d)(?!\s+(?:${PT_HOUR_UNIT}\b|${PT_DAY_PART_CONNECTOR}\s+(?:${PT_PERIOD_WORD})\b|e\s+mei[ao]\b|(?:(?:ao|as|a)\s+)?meio-dia\b|${PT_MEASURE_UNIT}\b))`
const PT_RANGE_UNIT_END = String.raw`${PT_RANGE_HOUR}(?::[0-5]\d|h(?:[0-5]\d)?)${PT_RANGE_END_WITHOUT_OWN_UNIT}`
const PT_RANGE_DAY_NAME = '(?:segundas?|segs?|tercas?|ter|quartas?|quas?|quintas?|quis?|sextas?|sexs?|sabados?|sabs?|domingos?|doms?)'
const PT_RANGE_CADENCE_WORD = String.raw`(?:toda|todo|todas|todos|diariamente|(?:a\s+)?cada|dias?\s+\d{1,2}|${PT_NUMBER}\s*(?:vez|vezes|x)|${PT_RANGE_DAY_NAME})`
const PT_RANGE_PLACE_LEAD = String.raw`(?:no|na|nos|nas|em|com|para|pra|pro|perto|antes|depois|sem)\s+[a-z]`
const PT_RANGE_SCHEDULE_BOUNDARY = String.raw`\s*(?:[,.;!?…]|$)|\s+${PT_DAY_PART_CONNECTOR}\s+(?:${PT_PERIOD_WORD})\b|\s+(?:e\s+)?(?:(?:as|aos|de|no|nos|na|nas|em)\s+)?${PT_RANGE_CADENCE_WORD}\b`
const PT_RANGE_FOLLOWER = String.raw`(?=${PT_RANGE_SCHEDULE_BOUNDARY}|\s+${PT_RANGE_PLACE_LEAD}|\s+(?:de|nas|nos|aos|por|pela|pelo|hoje|amanha|aqui|la)\b)`
const PT_SPOKEN_MINUTE_NUMBER = String.raw`(?:\d{1,2}(?=\s+${PT_MINUTE_UNIT}\b|${PT_RANGE_SCHEDULE_BOUNDARY})|(?:0[1-9]|[1-5]\d|5)(?![\w:]))`
const PT_RANGE_BARE_END_BEFORE_CADENCE = String.raw`${PT_RANGE_HOUR}${PT_RANGE_END_WITHOUT_OWN_UNIT}${PT_RANGE_FOLLOWER}`
const PT_RANGE_MINUTE_TAIL = String.raw`${ptOffsetTail(PT_SPOKEN_MINUTE_NUMBER)}(?:\s+${PT_MINUTE_UNIT}\b)?${PT_RANGE_FOLLOWER}`
const PT_RANGE_START_MARKS = String.raw`(?:\s+${PT_HOUR_UNIT}\b)?(?:\s+e\s+(?<startHalf>meia)\b(?!-))?(?:\s+${PT_DAY_PART_CONNECTOR}\s+(?<startPeriod>${PT_PERIOD_WORD})\b)?`
const PT_RANGE_END_MARKS = String.raw`(?:\s+${PT_HOUR_UNIT}\b)?(?:\s+e\s+meia\b(?!-))?(?:${PT_RANGE_MINUTE_TAIL})?(?:\s+${PT_DAY_PART_CONNECTOR}\s+(?<endPeriod>${PT_PERIOD_WORD})\b)?`
const PT_RANGE_END = String.raw`(?<endHour>${PT_RANGE_HOUR})(?::[0-5]\d|h(?:[0-5]\d)?)?${PT_RANGE_END_MARKS}${PT_RANGE_END_WITHOUT_OWN_UNIT}`
const PT_RANGE_MARKED_END = String.raw`${PT_RANGE_HOUR}(?::[0-5]\d|h(?:[0-5]\d)?)?\s+(?:${PT_HOUR_UNIT}\b|e\s+meia\b|${PT_DAY_PART_CONNECTOR}\s+(?:${PT_PERIOD_WORD})\b)`
const PT_RANGE_MINUTE_TAIL_END = String.raw`${PT_RANGE_HOUR}${PT_RANGE_MINUTE_TAIL}`
const PT_RANGE_NOON_END = String.raw`(?:ao|as|ate(?:\s+o)?)\s+(?<endNoon>meio-dia)(?!${PT_NOON_OFFSET_TAIL})(?:\s+e\s+mei[ao]\b(?!-))?(?:\s+${PT_DAY_PART_CONNECTOR}\s+(?:${PT_PERIOD_WORD})\b)?(?![\w-]|[:.,]\d)`
const PT_RANGE_A_JOINER = String.raw`a(?=\s+(?:${PT_RANGE_UNIT_END}|${PT_RANGE_BARE_END_BEFORE_CADENCE}|${PT_RANGE_MARKED_END}|${PT_RANGE_MINUTE_TAIL_END}))`
const PT_HOUR_RANGE = String.raw`\bdas\s+(${PT_RANGE_HOUR})(?::(?<startMinute>[0-5]\d)|h(?<startHMinute>[0-5]\d)?)?${PT_RANGE_START_MARKS}\s+(?:(?:(?:ate\s+as|ate|as)|${PT_RANGE_A_JOINER})\s+${PT_RANGE_END}|${PT_RANGE_NOON_END})`
const PT_DE_RANGE_JOINER = String.raw`(?:ate\s+as|as|${PT_RANGE_A_JOINER})`
const PT_DE_RANGE_SPACED_END = String.raw`${PT_RANGE_HOUR}(?::[0-5]\d)?\s+${PT_HOUR_UNIT}\b`
const PT_DE_RANGE_START_UNIT = String.raw`(?:\s+${PT_HOUR_UNIT}\b(?=\s+${PT_DE_RANGE_JOINER}\s+${PT_DE_RANGE_SPACED_END})|h(?<startHMinute>[0-5]\d)?\b|(?!h|\s+${PT_HOUR_UNIT}\b))`
const PT_DE_HOUR_RANGE = String.raw`\bde\s+(${PT_RANGE_HOUR})(?::(?<startMinute>[0-5]\d))?${PT_DE_RANGE_START_UNIT}(?:\s+e\s+(?<startHalf>meia)\b(?!-))?(?:\s+${PT_DAY_PART_CONNECTOR}\s+(?<startPeriod>${PT_PERIOD_WORD})\b)?\s+(?:${PT_DE_RANGE_JOINER}\s+${PT_RANGE_END}(?!\s+(?:vez|vezes|x)\b)|${PT_RANGE_NOON_END})`
const ARTICLE_GLUE = /^\.?(?:\s+feiras?)?\s+(?:as|aos)\s+$/u
const RANGE_OPENER = /(?:^|\s)d(?:e|as?|os?)\s+$/u
const WEEKDAY_GLUE_LEAD = /^\.?(?:\s+feiras?)?/u
const WEEKDAY_DASH_GLUE = /^\s*[-\u2013\u2014]\s*$/u
const WEEKDAY_WORD_GLUE = /^\s+(\S+(?:\s+\S+)?)\s+$/u
const WEEKDAY_RANGE_WORDS = new Set([
  'a', 'ao', 'aos', 'as', 'ate', 'ate a', 'ate o', 'ate ao', 'ate aos', 'ate as',
  'to', 'through', 'through to', 'thru', 'until',
  'til', 'till', "'til", "'till", '\u2019til', '\u2019till',
])
const MONTH_SCOPE_LEADS = new Set(['of', 'in', 'on', 'every', 'each', 'this', 'next', 'last'])
const MONTH_SCOPE_FILLERS = new Set(['the', 'every', 'each', 'this', 'next', 'last', 'odd', 'even'])
const PT_NOON =String.raw`\b(?:(?:ao|as|a)\s+)?meio-dia(?:\s+e\s+mei[ao]\b(?!-))?\b`
const EN_NOON = String.raw`\b(?:at\s+)?noon\b`

const PT_OFFSET_CONNECTORS = new Set(['para', 'pra', 'pro', 'antes', 'depois'])
const PT_OFFSET_ARTICLES = new Set(['o', 'do'])
const EN_OFFSET_WORDS = new Set([
  'half', 'quarter', 'five', 'ten', 'fifteen', 'twenty', 'min', 'mins', 'minute', 'minutes', 'hour', 'hours',
])
const EN_OFFSET_CONNECTORS = new Set(['past', 'after', 'to', 'before', 'till', 'til', 'until'])

const WEEKDAY_NEGATIONS = new Set([
  'menos', 'exceto', 'sem', 'nao', 'nunca', 'salvo', 'tirando',
  'except', 'excluding', 'not', 'never', 'without', "don't", 'cannot',
])
const WEEKDAY_QUALIFIERS = new Set([
  'on', 'in', 'at', 'for', 'from', 'to', 'of', 'the', 'an', 'this', 'that', 'these', 'those',
  'next', 'last', 'coming', 'upcoming', 'following', 'every', 'each',
  'ao', 'aos', 'as', 'no', 'nos', 'nas', 'na', 'a', 'o', 'os', 'em', 'de', 'do', 'dos', 'da', 'das',
  'para', 'um', 'uma', 'uns', 'umas', 'proxima', 'proximas', 'proximo', 'proximos',
  'neste', 'nestes', 'nesta', 'nestas', 'nesse', 'nesses', 'nessa', 'nessas',
  'este', 'estes', 'esta', 'estas', 'esse', 'esses', 'essa', 'essas', 'toda', 'todas', 'todo', 'todos',
])

const UNMODELED_WEEKDAY_QUALIFIERS = new Set([
  'first', 'second', 'third', 'fourth', 'fifth', 'last', 'next', 'coming', 'upcoming', 'following',
  'other', 'alternate', 'alternating', 'odd', 'even', 'monthly', 'fortnightly', 'biweekly',
  'month', 'months', 'year', 'years', 'this', 'that', 'these', 'those',
  'primeiro', 'primeira', 'segundo', 'terceiro', 'terceira', 'quarto',
  'quinto', 'ultimo', 'ultima', 'proximo', 'proxima', 'proximos', 'proximas',
  'alternado', 'alternada', 'alternados', 'alternadas', 'quinzenal', 'quinzenalmente',
  'mensal', 'mensalmente', 'mes', 'meses', 'ano', 'anos', 'pares', 'impares', 'sim', 'nao',
  'neste', 'nesta', 'nesse', 'nessa', 'este', 'esta', 'esse', 'essa',
])
const WEEKDAY_PREFIX_GLUE = new Set(['o', 'a', 'the', 'de', 'do', 'da'])
const WEEKDAY_PERIOD_WORDS = new Set(['month', 'months', 'year', 'years', 'mes', 'meses', 'ano', 'anos'])

interface WeekdayAlternation {
  start: number
  end: number
  weekdayIndexes: number[]
  scope: 'weekday' | 'following' | 'list'
}

function isPortugueseNoonOffset(before: string, after: string): boolean {
  const words = before.endsWith(' ') ? before.trimEnd().split(' ') : []
  if (PT_OFFSET_ARTICLES.has(words.at(-1) ?? '')) words.pop()
  const connector = words.pop() ?? ''
  const offset = words.pop() ?? ''
  if (PT_OFFSET_CONNECTORS.has(connector) && (PT_OFFSET_WORDS.has(offset) || /^\d{1,2}$/u.test(offset))) return true
  return PT_MINUTE_TAIL_START.test(after)
}

function isEnglishNoonOffset(before: string): boolean {
  const words = before.endsWith(' ') ? before.trimEnd().split(/[\s-]+/u) : []
  const connector = words.pop() ?? ''
  const offset = words.pop() ?? ''
  return EN_OFFSET_CONNECTORS.has(connector) && (EN_OFFSET_WORDS.has(offset) || /^\d{1,2}$/u.test(offset))
}

// WHY: segunda, terça, quarta, quinta and sexta are also ordinals ("segunda via", "quinta sinfonia", "sexta série"). Before a noun the word is the ordinal; a weekday comes before a joiner, an hour, a verb or nothing. https://github.com/orbit-habits/orbit-tickets/issues/3195
const PT_ORDINAL_WEEKDAY = /^(?:segunda|terca|quarta|quinta|sexta)$/u
const PT_WEEKDAY_NAME = new RegExp(`^${PT_RANGE_DAY_NAME}$`, 'u')
const PT_WEEKDAY_LEADS = new Set(['toda', 'todas', 'cada', 'proxima', 'nesta', 'nessa', 'esta', 'essa'])
// WHY: "next Monday" and "esta sexta" name one date, so the date reader keeps them. An ordinal of the month or a month scope names a day that Orbit cannot save. https://github.com/orbit-habits/orbit-tickets/issues/3195
const DATE_QUALIFIERS = new Set(['next', 'coming', 'upcoming', 'following', 'this', 'that', 'these', 'those',
  'proximo', 'proxima', 'proximos', 'proximas', 'neste', 'nesta', 'nesse', 'nessa', 'este', 'esta', 'esse', 'essa'])
const PT_WEEKDAY_FOLLOWERS = new Set([
  'e', 'ou', 'a', 'ao', 'aos', 'as', 'ate', 'de', 'da', 'do', 'das', 'dos', 'no', 'na', 'nas', 'nos', 'em', 'pra', 'pro', 'para',
  'com', 'sem', 'sim', 'nao', 'que', 'vem', 'feira', 'feiras', 'passada', 'proxima', 'depois', 'antes', 'apos', 'cedo', 'mais', 'tambem',
  'pela', 'pelo', 'manha', 'tarde', 'noite', 'madrugada', 'meio', 'agora', 'logo', 'sempre', 'toda', 'todo', 'todas', 'todos', 'cada', 'inteira', 'ja', 'so',
  'vou', 'tenho', 'tem', 'preciso', 'quero', 'devo', 'vamos', 'me', 'eu', 'semana', 'semanas', 'sim',
  'livre', 'livres', 'ocupada', 'cheia', 'inteira', 'tranquila', 'corrida', 'santa', 'anterior', 'seguinte',
])

function isPortugueseOrdinal(text: string, match: RegExpExecArray): boolean {
  if (!PT_ORDINAL_WEEKDAY.test(match[0])) return false
  const lead = text.slice(0, match.index).trimEnd().split(' ').at(-1) ?? ''
  if (PT_WEEKDAY_LEADS.has(lead)) return false
  const next = /^ ([a-z]+)(?![\w-])/u.exec(text.slice(match.index + match[0].length))?.[1]
  if (!next || PT_WEEKDAY_FOLLOWERS.has(next) || PT_WEEKDAY_NAME.test(next)) return false
  return !/(?:ar|er|ir|or|mente|al)$/u.test(next)
}

const WEEK_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const WORK_WEEK = WEEK_ORDER.slice(0, 5)
const WEEKEND = WEEK_ORDER.slice(5)

const LOCALE_PATTERNS: Record<SupportedLocale, LocalePatterns> = {
  'pt-BR': {
    weekdays: [
      { day: 'Sunday', pattern: /\b(?:domingos?|doms?\.?)(?!\w)/gu },
      { day: 'Monday', pattern: /\b(?:segundas?|segs?)(?:-feiras?|(?<=\bsegs?)\.)?(?!\w)/gu },
      { day: 'Tuesday', pattern: /\btercas?(?:-feiras?)?(?!\w)/gu },
      { day: 'Tuesday', pattern: /\bter\.?(?!\w)/gu, withNeighbor: true },
      { day: 'Wednesday', pattern: /\b(?:quartas?|quas?)(?:-feiras?|(?<=\bquas?)\.)?(?!\w)/gu },
      { day: 'Thursday', pattern: /\b(?:quintas?|quis?)(?:-feiras?|(?<=\bquis?)\.)?(?!\w)/gu },
      { day: 'Friday', pattern: /\b(?:sextas?|sexs?)(?:-feiras?|(?<=\bsexs?)\.)?(?!\w)/gu },
      { day: 'Saturday', pattern: /\b(?:sabados?|sabs?\.?)(?!\w)/gu },
    ],
    dayGroups: [
      { days: WORK_WEEK, pattern: /(?<![a-z])(?:(?:todo|cada) dia util|(?:(?:todos os|nos|em|aos) )?dias uteis)(?![a-z])/gu },
      { days: WEEKEND, pattern: /(?<![a-z])(?:(?:todo|cada) (?:fim|final) de semana|(?:(?:todos os|nos|em|aos) )?(?:fins|finais) de semana)(?![a-z])/gu },
    ],
    daily: /(?<![a-z])(todo dia|todos os dias|diariamente|toda manha|toda tarde|toda noite|toda madrugada)(?![a-z])/gu,
    count: new RegExp(String.raw`\b(${PT_NUMBER})\s*(?:vez|vezes|x)\s*(?:(?:por|na|a|em)\s*)?semana\b`, 'gu'),
    interval: new RegExp(String.raw`\ba\s+cada\s+(${PT_NUMBER})\s+semanas?\b`, 'gu'),
    weeklySuffix: /^\s+((?:a cada|de cada|cada|toda|por) semana|todas as semanas)\b/u,
    monthDays: [
      new RegExp(String.raw`\b(?:todo|todos os|em todo|cada|a cada)\s+dias?\s+${PT_MONTH_DAY_LIST}(?:${PT_MONTH_SUFFIX}(?![\w:])|${MONTH_DAY_LIST_END}|${PT_MONTH_DAY_BEFORE_NAME})`, 'gu'),
      new RegExp(String.raw`\b(?:(?:no|nos|em|todo)\s+)?dias?\s+${PT_MONTH_DAY_LIST}${PT_MONTH_SUFFIX}(?![\w:])`, 'gu'),
      new RegExp(String.raw`\b(?:todo|cada|a cada)\s+mes,?\s+(?:(?:no|nos|em)\s+)?dias?\s+${PT_MONTH_DAY_LIST}(?![\w:])`, 'gu'),
    ],
    yearDays: [
      new RegExp(String.raw`\b(?:todo|todos os|em todo|cada|a cada)\s+(?:dias?\s+)?${PT_YEAR_DAY}(?:,?\s+(?:de\s+)?${PT_YEARLY})?`, 'gu'),
      new RegExp(String.raw`\b${PT_YEARLY},?\s+(?:(?:em|no|na)\s+)?(?:dia\s+)?${PT_YEAR_DAY}`, 'gu'),
      new RegExp(String.raw`\b(?:(?:em|no)\s+)?(?:dia\s+)?${PT_YEAR_DAY},?\s+(?:de\s+)?${PT_YEARLY}`, 'gu'),
    ],
    months: PT_MONTHS,
    times: [
      new RegExp(PT_HOUR_RANGE, 'gu'),
      new RegExp(PT_DE_HOUR_RANGE, 'gu'),
      new RegExp(String.raw`\b(?:as|a)(?!\s+${PT_RANGE_HOUR}\s+${PT_MEASURE_UNIT}\b)\s+([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?|\s+e\s+(meia)\b(?!-))?\b${PT_DAY_PART}(?![:\dh]|[.,]\d)`, 'gu'),
      new RegExp(String.raw`(?<![\w:])(?<!\d[.,])([01]?\d|2[0-3]):([0-5]\d)\b${PT_DAY_PART}(?![:\d]|[.,]\d)`, 'gu'),
      new RegExp(String.raw`(?<![\w:])(?<!\d[.,])([01]?\d|2[0-3])h([0-5]\d)?\b${PT_DAY_PART}(?![:\d]|[.,]\d)`, 'gu'),
      /(?<![\w:])(?<!\d[.,])(1[0-2]|0?[1-9])\s+da\s+(manha|tarde|noite|madrugada)\b(?![:\d]|[.,]\d)/gu,
    ],
    noon: new RegExp(PT_NOON, 'gu'),
    isNoonOffset: isPortugueseNoonOffset,
    numberWords: PORTUGUESE_NUMBERS,
    isOrdinal: isPortugueseOrdinal,
    plural: /s(?:-feiras?)?$/u,
  },
  en: {
    weekdays: [
      { day: 'Sunday', pattern: /\b(?:sunday|sun)s?(?:(?<=\bsuns?)\.)?(?!\w)/gu },
      { day: 'Monday', pattern: /\b(?:monday|mon)s?(?:(?<=\bmons?)\.)?(?!\w)/gu },
      { day: 'Tuesday', pattern: /\b(?:tuesday|tues|tue)s?(?:(?<=\btues?)\.)?(?!\w)/gu },
      { day: 'Wednesday', pattern: /\b(?:wednesday|weds|wed)s?(?:(?<=\bweds?)\.)?(?!\w)/gu },
      { day: 'Thursday', pattern: /\b(?:thursday|thurs|thur|thu)s?(?:(?<=\b(?:thurs?|thus?))\.)?(?!\w)/gu },
      { day: 'Friday', pattern: /\b(?:friday|fri)s?(?:(?<=\bfris?)\.)?(?!\w)/gu },
      { day: 'Saturday', pattern: /\b(?:saturday|sat)s?(?:(?<=\bsats?)\.)?(?!\w)/gu },
    ],
    dayGroups: [
      { days: WORK_WEEK, pattern: /\b(?:(?:every|each) (?:weekday|workday|work day)|(?:(?:on|every|each) )?(?:weekdays|workdays|work days))\b/gu },
      { days: WEEKEND, pattern: /\b(?:(?:every|each) weekend|(?:on|at) the weekends?|(?:(?:on|every|each|at) )?weekends)\b/gu },
    ],
    daily: /\b(every day|daily|each day|every morning|every afternoon|every evening|every night)\b/gu,
    count: new RegExp(String.raw`\b(?:(once|twice)|(${EN_NUMBER})\s*(?:time|times|x))\s*(?:(?:a|per|each)\s*)?week\b`, 'gu'),
    interval: new RegExp(String.raw`\bevery\s+(${EN_NUMBER})\s+weeks?\b`, 'gu'),
    weeklySuffix: /^\s+((?:every|each|per|a) week)\b/u,
    monthDays: [
      new RegExp(String.raw`\b(?:on\s+)?(?:the\s+)?${EN_MONTH_DAY_LIST}\s+(?:(?:of\s+)?(?:every|each)\s+month|monthly)\b`, 'gu'),
      new RegExp(String.raw`\b(?:(?:every|each)\s+month|monthly),?\s+on\s+(?:the\s+)?${EN_MONTH_DAY_LIST}(?![\w:])`, 'gu'),
      new RegExp(String.raw`\bevery\s+${EN_MONTH_DAY_LIST}(?:\s+of\s+the\s+month(?![\w:])|${MONTH_DAY_LIST_END}|${EN_MONTH_DAY_BEFORE_NAME})`, 'gu'),
    ],
    yearDays: [
      new RegExp(String.raw`\b(?:every|each)\s+(?:year\s+on\s+)?${EN_YEAR_DAY}(?:,?\s+${EN_YEARLY})?`, 'gu'),
      new RegExp(String.raw`\b${EN_YEARLY},?\s+(?:on\s+)?${EN_YEAR_DAY}`, 'gu'),
      new RegExp(String.raw`\b(?:on\s+)?${EN_YEAR_DAY},?\s+${EN_YEARLY}`, 'gu'),
    ],
    months: EN_MONTHS,
    times: [
      new RegExp(String.raw`\bat\s+([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)?${EN_MERIDIEM}${EN_MERIDIEM_END}(?![:\dh]|[.,]\d)`, 'gu'),
      new RegExp(String.raw`(?<![\w:])(?<!\d[.,])([01]?\d|2[0-3]):([0-5]\d)${EN_MERIDIEM}${EN_MERIDIEM_END}(?![:\d]|[.,]\d)`, 'gu'),
      new RegExp(String.raw`(?<![\w:])(?<!\d[.,])([01]?\d|2[0-3])h([0-5]\d)?\b${EN_DAY_PART}(?![:\d]|[.,]\d)`, 'gu'),
      new RegExp(String.raw`(?<![\w:])(?<!\d[.,])(1[0-2]|0?[1-9])\s*${EN_MERIDIEM_WORD}${EN_MERIDIEM_END}(?![:\d]|[.,]\d)`, 'gu'),
    ],
    noon: new RegExp(EN_NOON, 'gu'),
    isNoonOffset: isEnglishNoonOffset,
    numberWords: ENGLISH_NUMBERS,
    plural: /(?:days|^(?:sun|mon|fri|sat)s)\.?$/u,
  },
}

function normalizePhrase(original: string): NormalizedPhrase {
  let text = ''
  const originalStarts: number[] = []
  const originalEnds: number[] = []
  let pendingSpaceStart: number | null = null
  for (let index = 0; index < original.length;) {
    const character = String.fromCodePoint(original.codePointAt(index)!)
    const end = index + character.length
    const normalized = character.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    if (!normalized && originalEnds.length > 0 && pendingSpaceStart === null) {
      originalEnds[originalEnds.length - 1] = end
    } else if (/\s/u.test(normalized)) {
      pendingSpaceStart ??= index
    } else {
      if (pendingSpaceStart !== null && text.length > 0) {
        text += ' '
        originalStarts.push(pendingSpaceStart)
        originalEnds.push(index)
      }
      pendingSpaceStart = null
      for (let offset = 0; offset < normalized.length; offset += 1) {
        text += normalized[offset]
        originalStarts.push(index)
        originalEnds.push(end)
      }
    }
    index = end
  }
  return { text, originalStarts, originalEnds }
}

function toToken(phrase: NormalizedPhrase, match: RegExpExecArray, kind: HabitPhraseTokenKind): HabitPhraseToken {
  const normalizedEnd = match.index + match[0].length - 1
  return { start: phrase.originalStarts[match.index]!, end: phrase.originalEnds[normalizedEnd]!, kind }
}

function maskRange(text: string, start: number, end: number): string {
  return `${text.slice(0, start)}${' '.repeat(end - start)}${text.slice(end)}`
}

function firstMatch(patterns: readonly RegExp[], text: string): RegExpExecArray | null {
  const matches = patterns.flatMap((pattern) => {
    pattern.lastIndex = 0
    return Array.from(text.matchAll(pattern))
  })
  return matches.sort((left, right) => left.index - right.index || right[0].length - left[0].length)[0] ?? null
}

function firstNoonMatch(text: string, patterns: LocalePatterns): RegExpExecArray | null {
  patterns.noon.lastIndex = 0
  const matches = Array.from(text.matchAll(patterns.noon))
  return matches.find((match) => {
    const before = text.slice(0, match.index)
    return !patterns.isNoonOffset(before, text.slice(match.index + match[0].length))
  }) ?? null
}

function parseNumber(value: string, words: Readonly<Record<string, number>>): number {
  return words[value] ?? Number.parseInt(value, 10)
}

function nightHour(hour: number): number {
  if (hour === 12) return 0
  return hour < 6 ? hour : hour + 12
}

function dawnHour(hour: number): number | null {
  if (hour === 12) return 0
  return hour <= 6 ? hour : null
}

const HOUR_IN_PERIOD: Readonly<Record<DayPeriod, (hour: number) => number | null>> = {
  morning: (hour) => (hour === 12 ? null : hour),
  afternoon: (hour) => (hour === 12 ? 12 : hour + 12),
  evening: (hour) => (hour === 12 ? null : hour + 12),
  night: nightHour,
  dawn: dawnHour,
}

function meridiemHour(hour: number, meridiem: 'am' | 'pm'): number | null {
  if (hour < 1 || hour > 12) return null
  return meridiem === 'pm' ? hour % 12 + 12 : hour % 12
}

function readPeriod(dayPart: string): DayPeriod | undefined {
  return DAY_PERIODS[dayPart.replace(/^(?:in the|at|of the) /u, '')]
}

function readDayPartHour(hour: number, dayPart: string): number | null {
  if (dayPart === 'am' || dayPart === 'pm') return meridiemHour(hour, dayPart)
  const period = readPeriod(dayPart)
  return period ? readPeriodHour(hour, period) : null
}

function readPeriodHour(hour: number, period: DayPeriod): number | null {
  if (hour === 0) return period === 'morning' || period === 'dawn' || period === 'night' ? 0 : null
  if (hour <= 12) return HOUR_IN_PERIOD[period](hour)
  return HOUR_IN_PERIOD[period](hour - 12) === hour ? hour : null
}

function readNightRangeStart(start: number, endHour: number): number {
  const small = readPeriodHour(start, 'night')
  if (small === null || small >= 12 || start < 1 || start > 12) return small ?? start
  const limit = endHour || 24
  if (small + 12 <= limit) return small + 12
  return small <= limit ? small : small + 12
}

function readRangeStartBeforeEnd(start: number, end: number, endPeriod: string): number | null {
  const period = DAY_PERIODS[endPeriod]!
  const endHour = readPeriodHour(end, period)
  if (endHour === null) return null
  if (period === 'night') return readNightRangeStart(start, endHour)
  const startInPeriod = readPeriodHour(start, period)
  if (startInPeriod !== null && startInPeriod <= (endHour || 24)) return startInPeriod
  return period === 'afternoon' ? start : readNightRangeStart(start, endHour)
}

function readRangeNightEnd(end: number, endPeriod: string | undefined): number | null {
  return readPeriodHour(end, endPeriod ? DAY_PERIODS[endPeriod]! : 'night')
}

function readRangeStartInPeriod(start: number, period: DayPeriod, end: number, endPeriod: string | undefined): number | null {
  if (period !== 'night') return readPeriodHour(start, period)
  const endHour = readRangeNightEnd(end, endPeriod)
  return endHour === null ? readPeriodHour(start, period) : readNightRangeStart(start, endHour)
}

function parseHourRange(match: RegExpExecArray, groups: Record<string, string | undefined>, impliedPeriod?: DayPeriod): string | null {
  const start = Number.parseInt(match[1]!, 10)
  const end = groups.endNoon ? 12 : Number.parseInt(groups.endHour!, 10)
  const endPeriod = groups.endNoon ? 'tarde' : groups.endPeriod
  const minute = groups.startHalf ? 30 : Number.parseInt(groups.startMinute ?? groups.startHMinute ?? '0', 10)
  let hour: number | null
  if (groups.startPeriod) hour = readRangeStartInPeriod(start, DAY_PERIODS[groups.startPeriod]!, end, endPeriod)
  else if (endPeriod) hour = readRangeStartBeforeEnd(start, end, endPeriod)
  else if (impliedPeriod) hour = readRangeStartInPeriod(start, impliedPeriod, end, undefined) ?? start
  else hour = start
  if (hour === null) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function parseTime(match: RegExpExecArray, impliedPeriod?: DayPeriod): string | null {
  if (match.groups?.endHour !== undefined || match.groups?.endNoon !== undefined) return parseHourRange(match, match.groups, impliedPeriod)
  if (match[1] === undefined) return /\se\s+mei[ao]$/u.test(match[0]) ? '12:30' : '12:00'
  const clockHour = Number.parseInt(match[1], 10)
  const suffixes = match.slice(2).map((value) => (value && /^[ap]\.m/u.test(value) ? `${value[0]}m` : value))
  const minute = suffixes.includes('meia')
    ? 30
    : Number.parseInt(suffixes.find((value) => value && /^\d+$/u.test(value)) ?? '0', 10)
  const dayPart = suffixes.find((value) => value && /^(?:am|pm|manha|madrugada|tarde|noite|in the |at |of the )/u.test(value))
  const spokenHour = dayPart
    ? readDayPartHour(clockHour, dayPart)
    : (impliedPeriod && readPeriodHour(clockHour, impliedPeriod)) ?? clockHour
  if (spokenHour === null) return null
  return `${String(spokenHour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

const DAY_PART_WORD = /(?:\b[ap]\.?m\b|[ap]\.m\.|\d[ap]m\b|\b(?:manha|tarde|noite|madrugada|morning|afternoon|evening|night)\b)/u
// WHY: only a list joins a second hour. "das 19h às 21h", "from 7 to 9" and "até 11h" join a range, which keeps its own reading. https://github.com/orbit-habits/orbit-tickets/issues/3195
const TIME_JOINER = /(?:\s*[,;&+]\s*|\s+(?:e|and)\s+)$/u

// WHY: an hour from 1 to 6 with no part of the day, written with no leading zero, reads as the morning but may mean the afternoon, so the person confirms it. https://github.com/orbit-habits/orbit-tickets/issues/3195
function isUnsureHour(match: RegExpExecArray): boolean {
  if (match[1] === undefined || match.groups?.endHour !== undefined || match.groups?.endNoon !== undefined) return false
  return /^[1-6]$/u.test(match[1]) && !DAY_PART_WORD.test(match[0])
}

function readTimeMatch(remaining: string, patterns: LocalePatterns, noon = true): { match: RegExpExecArray; dueTime: string } | null {
  const match = firstMatch(patterns.times, remaining) ?? (noon ? firstNoonMatch(remaining, patterns) : null)
  const dueTime = match ? parseTime(match) : null
  return match && dueTime ? { match, dueTime } : null
}

// WHY: the first hour fills the time. Each later hour joins the read with its joiner ("e às 20h", "and 7pm"), so the name never keeps half of it. https://github.com/orbit-habits/orbit-tickets/issues/3195
function extractTime(remaining: string, phrase: NormalizedPhrase, patterns: LocalePatterns) {
  const first = readTimeMatch(remaining, patterns)
  if (!first) return { dueTime: null, match: null, token: null, otherTokens: [], otherTimes: [], unsure: false, remaining }
  const { match, dueTime } = first
  let masked = maskRange(remaining, match.index, match.index + match[0].length)
  const otherTokens: HabitPhraseToken[] = []
  const otherTimes: string[] = []
  // WHY: "Remédio do meio-dia às 12h30" names the noon in the name, so only a clock hour counts as a second hour. https://github.com/orbit-habits/orbit-tickets/issues/3195
  for (let other = readTimeMatch(masked, patterns, false); other; other = readTimeMatch(masked, patterns, false)) {
    const joiner = TIME_JOINER.exec(masked.slice(0, other.match.index))
    if (!joiner) break
    const start = other.match.index - joiner[0].trimStart().length
    const end = other.match.index + other.match[0].length
    otherTokens.push({ start: phrase.originalStarts[start]!, end: phrase.originalEnds[end - 1]!, kind: 'time' })
    otherTimes.push(other.dueTime)
    masked = maskRange(masked, start, end)
  }
  return { dueTime, match, token: toToken(phrase, match, 'time'), otherTokens, otherTimes, unsure: isUnsureHour(match), remaining: masked }
}

function applyDailyPeriod(match: RegExpExecArray | null, dueTime: string | null, period: DayPeriod | undefined): string | null {
  return match && period ? parseTime(match, period) ?? dueTime : dueTime
}

function extractInterval(
  remaining: string,
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
): { intervalWeeks: number | null; token: HabitPhraseToken | null; remaining: string } {
  patterns.interval.lastIndex = 0
  const match = patterns.interval.exec(remaining)
  if (!match) return { intervalWeeks: null, token: null, remaining }

  const intervalWeeks = parseNumber(match[1]!, patterns.numberWords)
  if (intervalWeeks < 1 || intervalWeeks > MAX_HABIT_INTERVAL_WEEKS) {
    return { intervalWeeks: null, token: null, remaining }
  }

  return {
    intervalWeeks,
    token: toToken(phrase, match, 'interval'),
    remaining: maskRange(remaining, match.index, match.index + match[0].length),
  }
}

function extractMonthDays(
  remaining: string,
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
): { monthDays: number[]; token: HabitPhraseToken; remaining: string } | 'unresolved' | null {
  const match = firstMatch(patterns.monthDays, remaining)
  if (!match) return null
  const monthDays = Array.from(match[0].matchAll(/\d{1,2}/gu), (day) => Number.parseInt(day[0], 10))
  if (!monthDays.every(isHabitMonthDay)) return 'unresolved'
  return {
    monthDays: normalizeHabitMonthDays(monthDays),
    token: toToken(phrase, match, 'monthDay'),
    remaining: maskRange(remaining, match.index, match.index + match[0].length),
  }
}

const LONGEST_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function extractYearDay(
  remaining: string,
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
): { yearDay: HabitPhraseYearDay; token: HabitPhraseToken; remaining: string } | 'unresolved' | null {
  const match = firstMatch(patterns.yearDays, remaining)
  if (!match) return null
  const day = Number.parseInt(/\d{1,2}/u.exec(match[0])![0], 10)
  const month = patterns.months.findIndex((name) => new RegExp(String.raw`\b${name}\b`, 'u').test(match[0])) + 1
  if (day < 1 || day > LONGEST_MONTH[month - 1]!) return 'unresolved'
  return {
    yearDay: { month, day },
    token: toToken(phrase, match, 'yearDay'),
    remaining: maskRange(remaining, match.index, match.index + match[0].length),
  }
}

function buildYearDayRead(
  yearDay: NonNullable<ReturnType<typeof extractYearDay>>,
  patterns: LocalePatterns,
  dueTime: string | null,
  consumed: HabitPhraseToken[],
  phrase: NormalizedPhrase,
): HabitPhraseRead {
  const resolved = yearDay !== 'unresolved' && !hasOtherCadence(yearDay.remaining, patterns) && firstMatch(patterns.monthDays, yearDay.remaining) === null
  return {
    cadence: resolved ? 'yearly' : null, days: [], monthDays: [], yearDay: resolved ? yearDay.yearDay : null,
    frequencyQuantity: null, intervalWeeks: null, dueTime, held: resolved ? [] : heldWeekdays(phrase.text, phrase, patterns),
    consumed: resolved ? [...consumed, yearDay.token].sort((left, right) => left.start - right.start) : consumed,
  }
}

/** The next date of a yearly day, today or later, as yyyy-MM-dd. A 29 February waits for the next leap year. */
export function nextHabitPhraseYearDate(yearDay: HabitPhraseYearDay, referenceDate: string): string {
  const year = Number.parseInt(referenceDate.slice(0, 4), 10)
  for (let offset = 0; offset <= 8; offset += 1) {
    const candidateYear = year + offset
    const calendar = new Date(Date.UTC(candidateYear, yearDay.month - 1, yearDay.day))
    calendar.setUTCFullYear(candidateYear)
    if (calendar.getUTCMonth() !== yearDay.month - 1) continue
    const candidate = `${String(candidateYear).padStart(4, '0')}-${String(yearDay.month).padStart(2, '0')}-${String(yearDay.day).padStart(2, '0')}`
    if (candidate >= referenceDate) return candidate
  }
  return referenceDate
}

function hasOtherCadence(text: string, patterns: LocalePatterns): boolean {
  return matchWeekdays(text, patterns).length > 0 || firstMatch([patterns.count, patterns.interval, patterns.daily, ...patterns.dayGroups.map(({ pattern }) => pattern)], text) !== null
}

function buildMonthDayRead(
  monthDays: NonNullable<ReturnType<typeof extractMonthDays>>,
  patterns: LocalePatterns,
  dueTime: string | null,
  consumed: HabitPhraseToken[],
  phrase: NormalizedPhrase,
): HabitPhraseRead {
  const resolved = monthDays !== 'unresolved' && !hasOtherCadence(monthDays.remaining, patterns)
  return {
    cadence: resolved ? 'monthly' : null, days: [], monthDays: resolved ? monthDays.monthDays : [],
    frequencyQuantity: null, intervalWeeks: null, dueTime, held: resolved ? [] : heldWeekdays(phrase.text, phrase, patterns),
    consumed: resolved ? [...consumed, monthDays.token].sort((left, right) => left.start - right.start) : consumed,
  }
}

function extractCount(text: string, patterns: LocalePatterns): { match: RegExpExecArray; quantity: number } | null {
  patterns.count.lastIndex = 0
  const match = patterns.count.exec(text)
  if (!match) return null
  const quantity = parseNumber(match[1] ?? match[2]!, patterns.numberWords)
  return quantity > 0 ? { match, quantity } : null
}

const WEEKDAY_JOIN_MARK = String.raw`^\.?\s*(?:[,;/]|[-\u2013\u2014])?\s*`
const WEEKDAY_NEIGHBOR_GLUE = new RegExp(String.raw`${WEEKDAY_JOIN_MARK}(?:(?:e(?:\s+(?:as|aos))?|a|ao|aos|as|ate)\s+)?$`, 'u')
const SHORT_WEEKDAY = /^(?:seg|ter|qua|qui|sex|sab|dom)s?\.?$/u

function matchWeekdays(text: string, patterns: LocalePatterns) {
  const all = patterns.weekdays.flatMap(({ day, pattern, withNeighbor }) => {
    pattern.lastIndex = 0
    return Array.from(text.matchAll(pattern), (match) => ({ day, match, withNeighbor: withNeighbor === true }))
  }).filter(({ match }) => !patterns.isOrdinal?.(text, match))
  const standalone = all.filter((weekday) => !weekday.withNeighbor)
  const besideDay = ({ match }: (typeof all)[number]): boolean => standalone.some((other) => {
    const [first, second] = other.match.index < match.index ? [other.match, match] : [match, other.match]
    const glue = text.slice(first.index + first[0].length, second.index)
    if (first.index + first[0].length > second.index || !WEEKDAY_NEIGHBOR_GLUE.test(glue)) return false
    return SHORT_WEEKDAY.test(other.match[0]) || (RANGE_OPENER.test(text.slice(0, first.index)) && isWeekdayRangeGlue(glue))
  })
  return all
    .filter((weekday) => !weekday.withNeighbor || besideDay(weekday))
    .map(({ day, match }) => ({ day, match }))
    .sort((left, right) => left.match.index - right.match.index)
}

function matchOrdinalWords(phrase: NormalizedPhrase, patterns: LocalePatterns): HabitPhraseSpan[] {
  const { isOrdinal } = patterns
  if (!isOrdinal) return []
  return patterns.weekdays.flatMap(({ pattern }) => {
    pattern.lastIndex = 0
    return Array.from(phrase.text.matchAll(pattern)).filter((match) => isOrdinal(phrase.text, match)).map((match) => toSpan(phrase, match))
  })
}

function toSpan(phrase: NormalizedPhrase, match: RegExpExecArray): HabitPhraseSpan {
  const { start, end } = toToken(phrase, match, 'weekday')
  return { start, end }
}

function heldWeekdays(text: string, phrase: NormalizedPhrase, patterns: LocalePatterns): HabitPhraseSpan[] {
  return matchWeekdays(text, patterns).map(({ match }) => toSpan(phrase, match))
}

function hasUnmodeledWeekdayPrefix(text: string): boolean {
  for (const value of text.trim().split(/\s+/u).reverse().slice(0, 2)) {
    const word = value.replace(/[,.!?…;:]+$/u, '')
    if (UNMODELED_WEEKDAY_QUALIFIERS.has(word) || /^\d+(?:st|nd|rd|th|º|ª)$/u.test(word)) return true
    if (!WEEKDAY_PREFIX_GLUE.has(word)) return false
  }
  return false
}

function startsWithMonthScope(text: string): boolean {
  if (!/^\s/u.test(text)) return false
  const [lead = '', ...rest] = text.trim().split(/\s+/u)
  if (!MONTH_SCOPE_LEADS.has(lead)) return false
  const unit = rest.find((word) => !MONTH_SCOPE_FILLERS.has(word))
  return unit !== undefined && /^(?:months?|years?)\b/u.test(unit)
}

function hasUnmodeledWeekdaySuffix(text: string): boolean {
  const word = /^\s+(\S+)/u.exec(text)?.[1]?.replace(/[,.!?…;:]+$/u, '')
  if (word && UNMODELED_WEEKDAY_QUALIFIERS.has(word) && !WEEKDAY_PERIOD_WORDS.has(word)) return true
  return startsWithMonthScope(text)
    || /^\s+(?:de cada|a cada|do|da|de|cada|em|nas|nos)\s+(?:mes(?:es)?|anos?)\b/u.test(text)
    || /^\s+(?:of|in|on|every|each)\s+(?:the\s+)?(?:this|next|last|odd|even|alternate|alternating)\s+weeks?\b/u.test(text)
    || /^\s+(?:(?:de cada|a cada|do|da|de|cada|em|nas|nos)\s+)?semanas?\s+(?:pares|impares|alternadas)\b/u.test(text)
}

function hasUnmodeledWeekday(text: string, patterns: LocalePatterns): boolean {
  return matchWeekdays(text, patterns).some(({ match }) => {
    const prefix = text.slice(0, match.index)
    const suffix = text.slice(match.index + match[0].length)
    return hasUnmodeledWeekdayPrefix(prefix) || hasUnmodeledWeekdaySuffix(suffix)
  })
}

function hasDateQualifier(prefix: string): boolean {
  return prefix.trim().split(/\s+/u).slice(-2).some((word) => DATE_QUALIFIERS.has(word))
}

function unmodeledWeekdays(text: string, phrase: NormalizedPhrase, patterns: LocalePatterns): HabitPhraseSpan[] {
  return matchWeekdays(text, patterns).filter(({ match }) => {
    const prefix = text.slice(0, match.index)
    if (hasUnmodeledWeekdaySuffix(text.slice(match.index + match[0].length))) return true
    return hasUnmodeledWeekdayPrefix(prefix) && !hasDateQualifier(prefix)
  }).map(({ match }) => toSpan(phrase, match))
}

function matchPortugueseAlternation(text: string, patterns: LocalePatterns): WeekdayAlternation[] {
  const ranges: WeekdayAlternation[] = []
  const weekdays = matchWeekdays(text, patterns)
  for (const [index, { day, match }] of weekdays.entries()) {
    const end = match.index + match[0].length
    const next = weekdays[index + 1]
    if (!next || next.day !== day || !/^ sim,? $/u.test(text.slice(end, next.match.index))) continue
    const nextEnd = next.match.index + next.match[0].length
    const qualifier = /^ nao\b/u.exec(text.slice(nextEnd))
    if (qualifier) ranges.push({
      start: end, end: nextEnd + qualifier[0].length,
      weekdayIndexes: [index, index + 1], scope: 'weekday',
    })
  }
  if (weekdays.length > 0) {
    for (const match of text.matchAll(/\bsemana sim,? semana nao\b/gu)) {
      const end = match.index + match[0].length
      const weekdayIndexes = weekdays.flatMap(({ match: weekday }, index) => {
        const before = weekday.index + weekday[0].length <= match.index
          && /^\s*$/u.test(text.slice(weekday.index + weekday[0].length, match.index))
        const after = weekday.index >= end
          && /^\s+(?:(?:na|no|nas|nos|as|aos|em)\s+)?$/u.test(text.slice(end, weekday.index))
        return before || after ? [index] : []
      })
      ranges.push({ start: match.index, end, weekdayIndexes, scope: 'list' })
    }
  }
  return ranges
}

function getAlternatingWeekdayIndexes(text: string, weekdays: ReturnType<typeof matchWeekdays>, range: WeekdayAlternation): Set<number> {
  const indexes = new Set(range.weekdayIndexes)
  if (range.scope === 'weekday') return indexes
  for (const direction of range.scope === 'list' ? [-1, 1] : [1]) {
    for (const index of indexes) {
      const adjacent = index + direction
      if (!weekdays[adjacent]) continue
      const left = weekdays[Math.min(index, adjacent)]!.match
      const right = weekdays[Math.max(index, adjacent)]!.match
      if (/^\s*,?\s*(?:(?:and|e)\s+)?$/u.test(text.slice(left.index + left[0].length, right.index))) indexes.add(adjacent)
    }
  }
  return indexes
}

function extractAlternatingWeekdays(text: string, phrase: NormalizedPhrase, patterns: LocalePatterns, locale: SupportedLocale) {
  const weekdays = matchWeekdays(text, patterns)
  const ranges: WeekdayAlternation[] = locale === 'pt-BR'
    ? matchPortugueseAlternation(text, patterns)
    : weekdays.flatMap(({ match }, index) => {
      const qualifier = /\bevery other $/u.exec(text.slice(0, match.index))
      return qualifier ? [{ start: qualifier.index, end: match.index, weekdayIndexes: [index], scope: 'following' }] : []
    })
  const governed = new Set(ranges.flatMap((range) => [...getAlternatingWeekdayIndexes(text, weekdays, range)]))
  const consumed: HabitPhraseToken[] = []
  let remaining = text
  for (const { start, end } of ranges) {
    consumed.push({ start: phrase.originalStarts[start]!, end: phrase.originalEnds[end - 1]!, kind: 'interval' })
    remaining = maskRange(remaining, start, end)
  }
  return { consumed, remaining, mixed: ranges.length > 0 && governed.size !== weekdays.length }
}

function hasWeekdayNegation(text: string, locale: SupportedLocale): boolean {
  const words = Array.from(text.matchAll(/\b(don't|[a-z]+)\s+/gu))
  let cursor = text.length
  for (const match of words.reverse()) {
    if (match.index + match[0].length !== cursor) return false
    const word = match[1]!
    if (WEEKDAY_NEGATIONS.has(word)
      || (word === 'ser' && /\bsem $/u.test(text.slice(0, match.index)))
      || (locale === 'en' && word === 'no' && cursor === text.length)) return true
    if (!WEEKDAY_QUALIFIERS.has(word)) return false
    cursor = match.index
  }
  return false
}

function isWeekdayExclusionListSeparator(text: string): boolean {
  const separator = /^\s*,?\s*(?:and|e)\s+/u.exec(text) ?? /^\s*,\s*/u.exec(text)
  if (!separator) return false
  const preposition = text.slice(separator[0].length)
  return preposition === '' || /^(?:on|aos|as|no|nos|nas)\s+$/u.test(preposition)
}

function readWeekdayExclusion(
  remaining: string,
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
  locale: SupportedLocale,
): { days: string[]; consumed: HabitPhraseToken[]; dailyPeriod?: DayPeriod } | 'unresolved' | null {
  const weekdays = matchWeekdays(remaining, patterns)
  if (!weekdays.some(({ match }) => hasWeekdayNegation(remaining.slice(0, match.index), locale))) return null
  const exclusions = [...remaining.matchAll(/\b(?:menos|exceto|sem ser|except|but not)\b/gu)]
    .filter((exclusion) => weekdays.some(({ match }) => /^\s+(?:(?:on|aos|as|no|nos|nas|a|o)\s+)?$/u.test(remaining.slice(exclusion.index + exclusion[0].length, match.index))))
  if (exclusions.length !== 1) return 'unresolved'
  const exclusion = exclusions[0]!
  const prefix = remaining.slice(0, exclusion.index)
  if (/^\s*(?:do not|don't|cannot|nao|nunca|never)\b/u.test(prefix)) return 'unresolved'
  const daily = firstMatch([patterns.daily], prefix)
  if (prefix.trim() && (!daily || prefix.slice(daily.index + daily[0].length).replace(/[\s,;]+/gu, ''))) return 'unresolved'
  if (firstMatch([patterns.count, patterns.interval], prefix) || /\b(?:weekdays?|weekends?|uteis|fim|fins)\b/u.test(prefix)) return 'unresolved'
  let cursor = exclusion.index + exclusion[0].length
  for (const [index, { match }] of weekdays.entries()) {
    const glue = remaining.slice(cursor, match.index)
    const allowed = index === 0
      ? /^\s+(?:(?:on|aos|as|no|nos|nas|a|o)\s+)?$/u.test(glue)
      : isWeekdayExclusionListSeparator(glue)
    if (match.index < cursor || !allowed) return 'unresolved'
    cursor = match.index + match[0].length
  }
  if (remaining.slice(cursor).replace(/[\s,.!?…;:]+/gu, '')) return 'unresolved'
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    .filter((day) => !weekdays.some((weekday) => weekday.day === day))
  if (days.length === 0) return 'unresolved'
  const consumed: HabitPhraseToken[] = [{
    start: phrase.originalStarts[exclusion.index]!, end: phrase.originalEnds[cursor - 1]!, kind: 'weekday',
  }]
  if (daily) consumed.unshift(toToken(phrase, daily, 'daily'))
  return { days, consumed, dailyPeriod: daily ? PERIOD_OF_DAILY_WORD[daily[1]!] : undefined }
}

function subtractConsumedTokens(token: HabitPhraseToken, consumed: HabitPhraseToken[]): HabitPhraseToken[] {
  const fragments: HabitPhraseToken[] = []
  let start = token.start
  for (const existing of consumed) {
    if (existing.end <= start || existing.start >= token.end) continue
    if (existing.start > start) fragments.push({ ...token, start, end: existing.start })
    start = existing.end
  }
  if (start < token.end) fragments.push({ ...token, start })
  return fragments
}

function buildWeekdayExclusionRead(
  exclusion: { days: string[]; consumed: HabitPhraseToken[] } | 'unresolved',
  dueTime: string | null,
  consumed: HabitPhraseToken[],
  held: HabitPhraseSpan[],
): HabitPhraseRead {
  const resolved = exclusion !== 'unresolved'
  return {
    cadence: resolved ? 'fixed' : null, days: resolved ? exclusion.days : [], monthDays: [],
    frequencyQuantity: null, intervalWeeks: null, dueTime, held,
    consumed: resolved
      ? [...consumed, ...exclusion.consumed.flatMap((token) => subtractConsumedTokens(token, consumed))].sort((left, right) => left.start - right.start)
      : consumed,
  }
}

function isWeekdayRangeGlue(glue: string): boolean {
  const rest = glue.replace(WEEKDAY_GLUE_LEAD, '')
  if (WEEKDAY_DASH_GLUE.test(rest)) return true
  const words = WEEKDAY_WORD_GLUE.exec(rest)?.[1]
  return words !== undefined && WEEKDAY_RANGE_WORDS.has(words.split(/\s+/u).join(' '))
}

function isWeekdayRangeLink(text: string, weekdays: ReturnType<typeof matchWeekdays>, index: number): boolean {
  const left = weekdays[index]?.match
  const right = weekdays[index + 1]?.match
  if (!left || !right) return false
  const glue = text.slice(left.index + left[0].length, right.index)
  if (!isWeekdayRangeGlue(glue)) return false
  return !ARTICLE_GLUE.test(glue) || RANGE_OPENER.test(text.slice(0, left.index))
}

function startsIsolatedWeekdayRange(text: string, weekdays: ReturnType<typeof matchWeekdays>, index: number): boolean {
  return isWeekdayRangeLink(text, weekdays, index)
    && !isWeekdayRangeLink(text, weekdays, index - 1)
    && !isWeekdayRangeLink(text, weekdays, index + 1)
}

function expandWeekdayRanges(text: string, weekdays: ReturnType<typeof matchWeekdays>): string[] {
  const days: string[] = []
  for (const [index, { day }] of weekdays.entries()) {
    if (startsIsolatedWeekdayRange(text, weekdays, index - 1)) continue
    days.push(day)
    if (!startsIsolatedWeekdayRange(text, weekdays, index)) continue
    const from = WEEK_ORDER.indexOf(day)
    const span = (WEEK_ORDER.indexOf(weekdays[index + 1]!.day) - from + 7) % 7
    const length = span === 0 ? 6 : span
    for (let step = 1; step <= length; step += 1) days.push(WEEK_ORDER[(from + step) % 7]!)
  }
  return days
}

function readFixedWeekdays(remaining: string, phrase: NormalizedPhrase, patterns: LocalePatterns, weekdayMatches: ReturnType<typeof matchWeekdays>) {
  const consumed: HabitPhraseToken[] = []
  for (const [index, { match }] of weekdayMatches.entries()) {
    if (startsIsolatedWeekdayRange(remaining, weekdayMatches, index - 1)) continue
    const closing = startsIsolatedWeekdayRange(remaining, weekdayMatches, index) ? weekdayMatches[index + 1]!.match : match
    consumed.push({ ...toToken(phrase, match, 'weekday'), end: toToken(phrase, closing, 'weekday').end })
    const weekdayEnd = closing.index + closing[0].length
    const suffix = patterns.weeklySuffix.exec(remaining.slice(weekdayEnd))
    if (!suffix) continue
    const end = weekdayEnd + suffix[0].length
    consumed.push({ start: phrase.originalStarts[end - suffix[1]!.length]!, end: phrase.originalEnds[end - 1]!, kind: 'interval' })
  }
  return { days: [...new Set(expandWeekdayRanges(remaining, weekdayMatches))], consumed }
}

function matchDayGroups(text: string, patterns: LocalePatterns): Array<{ days: readonly string[]; match: RegExpExecArray }> {
  return patterns.dayGroups.flatMap(({ days, pattern }) => {
    pattern.lastIndex = 0
    const match = pattern.exec(text)
    return match ? [{ days, match }] : []
  })
}

const REPEAT_LEADS = new Set(['toda', 'todas', 'todo', 'todos', 'cada', 'every', 'each'])
const REPEAT_WORDS = new Set([
  'semana', 'semanas', 'semanal', 'semanalmente', 'quinzenal', 'quinzenalmente', 'mensal', 'mensalmente', 'anual', 'anualmente',
  'week', 'weeks', 'weekly', 'biweekly', 'fortnightly', 'monthly', 'yearly', 'annually',
])

// WHY: one weekday with no repeat word is the next one in the calendar of the account, as DESIGN.md says in "Repetition". https://github.com/orbit-habits/orbit-tickets/issues/3195
function isLoneWeekday(remaining: string, patterns: LocalePatterns, weekdays: ReturnType<typeof matchWeekdays>, fixed: ReturnType<typeof readFixedWeekdays>): boolean {
  if (weekdays.length !== 1 || fixed.days.length !== 1 || fixed.consumed.length !== 1) return false
  const { match } = weekdays[0]!
  if (patterns.plural.test(match[0])) return false
  const leads = remaining.slice(0, match.index).split(/[\s,.;:!?…]+/u).filter(Boolean).slice(-3)
  if (leads.some((word) => REPEAT_LEADS.has(word))) return false
  if (remaining.split(/[^a-z]+/u).some((word) => REPEAT_WORDS.has(word))) return false
  return firstMatch([patterns.count, patterns.daily], remaining) === null
}

function isLoneWeekdayPhrase(remaining: string, phrase: NormalizedPhrase, patterns: LocalePatterns): boolean {
  if (matchDayGroups(remaining, patterns).length > 0) return false
  const weekdays = matchWeekdays(remaining, patterns)
  return weekdays.length === 1 && isLoneWeekday(remaining, patterns, weekdays, readFixedWeekdays(remaining, phrase, patterns, weekdays))
}

function extractCadence(remaining: string, phrase: NormalizedPhrase, patterns: LocalePatterns) {
  const consumed: HabitPhraseToken[] = []
  const groups = matchDayGroups(remaining, patterns)
  for (const { match } of groups) {
    consumed.push(toToken(phrase, match, 'weekday'))
    remaining = maskRange(remaining, match.index, match.index + match[0].length)
  }
  const groupDays = groups.flatMap(({ days }) => days)
  const weekdayMatches = matchWeekdays(remaining, patterns)

  let cadence: HabitPhraseCadence | null = null
  let days: string[] = []
  let frequencyQuantity: number | null = null
  let dailyPeriod: DayPeriod | undefined
  if (weekdayMatches.length > 0) {
    cadence = 'fixed'
    const fixed = readFixedWeekdays(remaining, phrase, patterns, weekdayMatches)
    days = groups.length > 0 ? WEEK_ORDER.filter((day) => groupDays.includes(day) || fixed.days.includes(day)) : fixed.days
    consumed.push(...fixed.consumed)
  } else if (groups.length > 0) {
    cadence = 'fixed'
    days = WEEK_ORDER.filter((day) => groupDays.includes(day))
  } else {
    const count = extractCount(remaining, patterns)
    if (count) {
      cadence = 'flexible'
      frequencyQuantity = count.quantity
      consumed.push(toToken(phrase, count.match, 'count'))
      remaining = maskRange(remaining, count.match.index, count.match.index + count.match[0].length)
    }
    if (!cadence) {
      patterns.daily.lastIndex = 0
      const dailyMatch = patterns.daily.exec(remaining)
      if (dailyMatch) {
        cadence = 'daily'
        dailyPeriod = PERIOD_OF_DAILY_WORD[dailyMatch[1]!]
        consumed.push(toToken(phrase, dailyMatch, 'daily'))
      }
    }
  }

  return { cadence, days, frequencyQuantity, dailyPeriod, consumed }
}

export function readHabitPhrase(text: string, locale: SupportedLocale, options: HabitPhraseReadOptions = {}): HabitPhraseRead {
  const phrase = normalizePhrase(text)
  const patterns = LOCALE_PATTERNS[locale]
  const time = extractTime(phrase.text, phrase, patterns)
  const read = readSchedule(phrase, patterns, locale, time, options)
  const held = [...(read.held ?? []), ...matchOrdinalWords(phrase, patterns)].sort((left, right) => left.start - right.start)
  return {
    ...read,
    held,
    otherTimes: time.otherTimes,
    timeUnsure: time.unsure && !DAY_PART_WORD.test(phrase.text),
  }
}

function readDayRepeat(
  remaining: string,
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
  { dueTime, consumed, options }: { dueTime: string | null; consumed: HabitPhraseToken[]; options: HabitPhraseReadOptions },
): HabitPhraseRead | null {
  const yearDay = options.noYearDay ? null : extractYearDay(remaining, phrase, patterns)
  if (yearDay) return buildYearDayRead(yearDay, patterns, dueTime, consumed, phrase)
  const monthDays = extractMonthDays(remaining, phrase, patterns)
  return monthDays ? buildMonthDayRead(monthDays, patterns, dueTime, consumed, phrase) : null
}

function readSchedule(
  phrase: NormalizedPhrase,
  patterns: LocalePatterns,
  locale: SupportedLocale,
  time: ReturnType<typeof extractTime>,
  options: HabitPhraseReadOptions,
): HabitPhraseRead {
  const consumed: HabitPhraseToken[] = []
  let dueTime = time.dueTime
  if (time.token) consumed.push(time.token, ...time.otherTokens)
  let remaining = time.remaining
  const refuse = () => buildWeekdayExclusionRead('unresolved', dueTime, consumed, heldWeekdays(remaining, phrase, patterns))

  const dayRead = readDayRepeat(remaining, phrase, patterns, { dueTime, consumed, options })
  if (dayRead) return dayRead

  const alternating = extractAlternatingWeekdays(remaining, phrase, patterns, locale)
  if (alternating.mixed) return refuse()
  remaining = alternating.remaining
  if (hasUnmodeledWeekday(remaining, patterns)) return buildWeekdayExclusionRead('unresolved', dueTime, consumed, unmodeledWeekdays(remaining, phrase, patterns))
  if (matchDayGroups(remaining, patterns).some(({ match }) => hasWeekdayNegation(remaining.slice(0, match.index), locale))) return refuse()
  const exclusion = readWeekdayExclusion(remaining, phrase, patterns, locale)
  if (exclusion) {
    if (exclusion === 'unresolved' || alternating.consumed.length > 0) return refuse()
    return buildWeekdayExclusionRead(exclusion, applyDailyPeriod(time.match, dueTime, exclusion.dailyPeriod), consumed, [])
  }

  const interval = extractInterval(remaining, phrase, patterns)
  const hasAlternation = alternating.consumed.length > 0
  if (hasAlternation && interval.intervalWeeks !== null && interval.intervalWeeks !== 2) return refuse()
  const intervalWeeks = hasAlternation ? 2 : interval.intervalWeeks
  consumed.push(...alternating.consumed)
  if (interval.token) consumed.push(interval.token)
  remaining = interval.remaining

  const loneDate = intervalWeeks === null && !options.loneWeekdayRepeats && isLoneWeekdayPhrase(remaining, phrase, patterns)
  const cadenceRead = loneDate ? { cadence: null, days: [], frequencyQuantity: null, dailyPeriod: undefined, consumed: [] } : extractCadence(remaining, phrase, patterns)
  dueTime = applyDailyPeriod(time.match, dueTime, cadenceRead.dailyPeriod)
  consumed.sort((left, right) => left.start - right.start)
  consumed.push(...cadenceRead.consumed.flatMap((token) => subtractConsumedTokens(token, consumed)))

  consumed.sort((left, right) => left.start - right.start)
  return {
    cadence: cadenceRead.cadence,
    days: cadenceRead.days,
    monthDays: [],
    frequencyQuantity: cadenceRead.frequencyQuantity,
    intervalWeeks,
    dueTime,
    consumed,
  }
}

/** The one rule for a repeat in the words: a cadence, or a bare interval such as "every 2 weeks". The habit flow and onboarding both read it here. */
export function habitPhraseRepeats(read: Pick<HabitPhraseRead, 'cadence' | 'intervalWeeks'>): boolean {
  return read.cadence !== null || read.intervalWeeks !== null
}

export function segmentHabitPhrase(text: string, consumed: readonly HabitPhraseToken[]): HabitPhraseSegment[] {
  if (text.length === 0) return []
  const segments: HabitPhraseSegment[] = []
  let cursor = 0
  for (const token of consumed) {
    if (token.start > cursor) segments.push({ text: text.slice(cursor, token.start), consumed: false })
    segments.push({ text: text.slice(token.start, token.end), consumed: true })
    cursor = token.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), consumed: false })
  return segments
}

export function readTypedHabitPhrase(title: string, locale: SupportedLocale, type: 'task' | 'habit' | null | undefined, general: boolean, options: HabitPhraseReadOptions = {}): HabitPhraseRead {
  const read = readHabitPhrase(title, locale, options)
  if (!general && type !== 'task') return read
  return { ...read, cadence: null, days: [], monthDays: [], yearDay: null, frequencyQuantity: null, intervalWeeks: null,
    dueTime: general ? null : read.dueTime,
    otherTimes: general ? [] : read.otherTimes, timeUnsure: general ? false : read.timeUnsure,
    consumed: general ? [] : read.consumed.filter((token) => token.kind === 'time') }
}

export function isWeeklyRecurrencePhrase(text: string): boolean {
  const normalized = text.trim().toLowerCase().replace(/\s+/gu, ' ')
  return /^[.!?…,;:]*\s*(?:toda semana|todas as semanas|semanalmente|every week|weekly)\s*[.!?…,;:]*$/u.test(normalized)
}

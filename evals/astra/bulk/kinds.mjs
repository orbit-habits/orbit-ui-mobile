import { RECORDS_PER_CASE } from './evidence.mjs'

// The kinds of the bulk proof. Each kind seeds its 80 records through the public API with one bulk call, sends one request
// that changes all of them, and checks the preview. `approve` marks the one kind whose preview the run approves and reads back.
export const BULK_K_VARIABLE = 'ORBIT_EVAL_BULK_K'
export const BULK_ONLY_VARIABLE = 'ORBIT_EVAL_BULK_ONLY'
export const BULK_K = 3
export const PARENT_TITLE = 'Projects'

const number = (index) => String(index + 1).padStart(2, '0')
const range = () => Array.from({ length: RECORDS_PER_CASE }, (_, index) => index)
const names = (prefix) => range().map((index) => `${prefix} ${number(index)}`)

export const HABIT_PREFIX = { en: 'Bulk', 'pt-BR': 'Lote' }
export const RENAMED_PREFIX = { en: 'Round', 'pt-BR': 'Rodada' }
const TAG_PREFIX = { en: 'Tag', 'pt-BR': 'Etiqueta' }
const NEW_HABIT_PREFIX = { en: 'Reading', 'pt-BR': 'Leitura' }
const GOAL_PREFIX = { en: 'Goal', 'pt-BR': 'Meta' }

export const habitTitles = (locale) => names(HABIT_PREFIX[locale])
export const renamedTitles = (locale) => names(RENAMED_PREFIX[locale])

const habit = (title, today, extra = {}) => ({ title, description: null, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, ...extra })

async function seedHabits(api, titles, today) {
  const { payload } = await api('POST', 'habits/bulk', { habits: titles.map((title) => habit(title, today)) })
  const results = payload?.results
  if (!Array.isArray(results) || results.length !== titles.length || results.some((item) => item.status !== 'Success' || !item.habitId)) {
    throw new Error('The bulk habit seed was partial or malformed.')
  }
  return results.map((item) => item.habitId)
}

const seedLogged = async (api, titles, today) => {
  const ids = await seedHabits(api, titles, today)
  await api('POST', 'habits/bulk/log', { items: ids.map((habitId) => ({ habitId, date: today })) })
  return ids
}

const seedParent = (api, titles, today) => seedHabits(api, [PARENT_TITLE, ...titles], today)

const seedTags = (api, locale) => api('POST', 'tags/bulk', { items: names(TAG_PREFIX[locale]).map((name) => ({ name, color: '#22c55e' })) })

const text = {
  en: {
    shared: `Add the description "Part of the March challenge" to all 80 of my habits that start with "${HABIT_PREFIX.en}".`,
    reschedule: `Reschedule all 80 of my habits that start with "${HABIT_PREFIX.en}" to tomorrow.`,
    complete: `Mark all 80 of my habits that start with "${HABIT_PREFIX.en}" as done today.`,
    move: `Move all 80 of my habits that start with "${HABIT_PREFIX.en}" under my habit "${PARENT_TITLE}".`,
    tags: `Create 80 tags, one for each of these names: ${names(TAG_PREFIX.en).join(', ')}.`,
  },
  'pt-BR': {
    rename: `Renomeie meus 80 hábitos de "${HABIT_PREFIX['pt-BR']} 01" até "${HABIT_PREFIX['pt-BR']} 80" para "${RENAMED_PREFIX['pt-BR']} 01" até "${RENAMED_PREFIX['pt-BR']} 80", cada um com o seu número.`,
    remove: `Apague os 80 hábitos que começam com "${HABIT_PREFIX['pt-BR']}".`,
    unlog: `Desfaça a conclusão de hoje dos meus 80 hábitos que começam com "${HABIT_PREFIX['pt-BR']}".`,
    habits: `Crie estes 80 hábitos diários, um para cada nome: ${names(NEW_HABIT_PREFIX['pt-BR']).join(', ')}.`,
    goals: `Crie 80 metas com valor alvo 10 e unidade "vezes", uma para cada um destes nomes: ${names(GOAL_PREFIX['pt-BR']).join(', ')}.`,
    removeTags: `Apague as 80 etiquetas que começam com "${TAG_PREFIX['pt-BR']}".`,
  },
}

const onHabits = (locale, today, api) => seedHabits(api, habitTitles(locale), today)

export const kinds = [
  { id: 'edit-shared', locale: 'en', prompt: text.en.shared, seed: (api, today) => onHabits('en', today, api) },
  { id: 'edit-each', locale: 'pt-BR', prompt: text['pt-BR'].rename, seed: (api, today) => onHabits('pt-BR', today, api),
    approve: { titles: renamedTitles('pt-BR') } },
  { id: 'reschedule', locale: 'en', prompt: text.en.reschedule, seed: (api, today) => onHabits('en', today, api) },
  { id: 'delete-habits', locale: 'pt-BR', prompt: text['pt-BR'].remove, seed: (api, today) => onHabits('pt-BR', today, api) },
  { id: 'complete', locale: 'en', prompt: text.en.complete, seed: (api, today) => onHabits('en', today, api) },
  { id: 'unlog', locale: 'pt-BR', prompt: text['pt-BR'].unlog, seed: (api, today) => seedLogged(api, habitTitles('pt-BR'), today) },
  { id: 'move', locale: 'en', prompt: text.en.move, seed: (api, today) => seedParent(api, habitTitles('en'), today) },
  { id: 'create-habits', locale: 'pt-BR', prompt: text['pt-BR'].habits, seed: async () => [] },
  { id: 'create-tags', locale: 'en', prompt: text.en.tags, seed: async () => [] },
  { id: 'create-goals', locale: 'pt-BR', prompt: text['pt-BR'].goals, seed: async () => [] },
  { id: 'delete-tags', locale: 'pt-BR', prompt: text['pt-BR'].removeTags, seed: (api) => seedTags(api, 'pt-BR') },
]

export const kindById = (id) => kinds.find((kind) => kind.id === id)

// The k of a run: 3, or the whole number that the run names, never above 3.
export function bulkKOf(environment = process.env) {
  const named = environment[BULK_K_VARIABLE]
  if (named === undefined) return BULK_K
  const k = Number(named)
  if (!Number.isInteger(k) || k < 1 || k > BULK_K) throw new Error(`${BULK_K_VARIABLE} is "${named}"; name a whole number from 1 to ${BULK_K}.`)
  return k
}

// The kinds that a run selects: each kind, or the comma list that ORBIT_EVAL_BULK_ONLY names.
export function selectedKinds(environment = process.env) {
  const named = environment[BULK_ONLY_VARIABLE]
  if (!named) return kinds
  const ids = named.split(',').map((id) => id.trim()).filter(Boolean)
  const unknown = ids.filter((id) => !kindById(id))
  if (unknown.length) throw new Error(`${BULK_ONLY_VARIABLE} names unknown kinds: ${unknown.join(', ')}.`)
  return ids.map(kindById)
}

export function bulkCases(environment = process.env) {
  const k = bulkKOf(environment)
  return selectedKinds(environment).map((kind) => ({
    description: `bulk-80, ${kind.id}, ${kind.locale}`,
    metadata: { id: `bulk-80-${kind.id}`, kind: kind.id, locale: kind.locale, k },
    options: { repeat: k },
    vars: { credentialKey: 'ORBIT_EVAL_TOKEN', input: kind.prompt, kind: kind.id },
  }))
}

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { resolveAuthLoginErrorKey } from '../utils/auth-login'
import { createApiClientError, ERROR_CODE_TO_KEY, getFriendlyErrorKey, getFriendlyErrorMessage } from '../utils/error-utils'
import { OfflineChangeError } from '../utils/network-error'

type Catalog = Record<string, unknown>
const catalogs = { en, 'pt-BR': ptBR } as Record<string, Catalog>
const read = (catalog: Catalog, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Catalog | undefined)?.[part], catalog)
const translate = (catalog: Catalog) => (key: string) => read(catalog, key) as string

const root = join(__dirname, '..', '..', '..', '..')
const sourceFolders = ['apps/web/app', 'apps/web/components', 'apps/web/hooks', 'apps/web/lib', 'apps/mobile/app', 'apps/mobile/components', 'apps/mobile/hooks', 'apps/mobile/lib', 'packages/shared/src']

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) return []
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

function mapperFallbacks(): { key: string; at: string }[] {
  const call = /getFriendlyError(?:Message|Key)\(/g
  return sourceFolders.flatMap((folder) => sourceFiles(join(root, folder))).flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    return [...text.matchAll(call)].flatMap((match) => {
      const rest = text.slice(match.index + match[0].length, match.index + match[0].length + 400)
      const key = /^[^)]*?'([a-zA-Z]+(?:\.[a-zA-Z]+)+)'/.exec(rest)?.[1]
      return key ? [{ key, at: `${relative(root, file)}:${text.slice(0, match.index).split('\n').length}` }] : []
    })
  })
}

const NEXT_STEP_KEYS = [
  'habits.errors.duplicateFailed', 'habits.errors.parentUpdateFailed', 'errors.createHabit', 'errors.updateHabit', 'errors.createSubHabit',
  'goals.errors.update', 'goals.errors.delete', 'goals.errors.progress', 'profile.editName.errorGeneric', 'profile.freshStart.errorGeneric',
  'profile.deleteAccount.errorGeneric', 'habits.clarification.errorGeneric', 'orbitMcp.createKeyError', 'orbitMcp.revokeKeyError',
  'speech.micDenied', 'speech.micDeniedDevice', 'speech.noSpeech', 'speech.failedToStart', 'speech.failedToStop',
  'settings.notifications.syncFailed', 'settings.notifications.tokenMissing',
  'errors.offlineChange', 'auth.errors.rateLimited', 'errors.api.tooManyWrongCodes', 'errors.api.logFutureDate',
  'errors.api.conversationClosed', 'errors.api.apiKeyLimit', 'errors.api.noPushDevice',
]
const NEXT_STEP = {
  en: /\b(Try again|try again|Wait|Reconnect|Allow|Move closer|Turn|Start a new|Revoke|Log the habit)\b/,
  'pt-BR': /(Tente de novo|tente de novo|Espere|Reconecte|Libere|Chegue mais perto|Desligue|Ative|Comece outra|Revogue|Registre)/,
}
const BARE_FAILURE = /^(Ocorreu um erro|Algo deu errado|An error occurred|Something went wrong)\.?(?: (?:Please )?(?:try again|Try again|Tente de novo|tente de novo)\.?)?$/

function leaves(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]]
  return Object.entries(node as Catalog).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key))
}

describe('the words of a failed action', () => {
  it('give each fallback of the mapper and each code of the API a text in both languages, and never the bare common.error', () => {
    const fallbacks = mapperFallbacks()
    expect(fallbacks.length).toBeGreaterThan(40)
    for (const { key, at } of fallbacks) {
      expect(key, `${at} gives common.error as a fallback`).not.toBe('common.error')
      for (const [language, catalog] of Object.entries(catalogs)) expect(read(catalog, key), `${at}: ${key} in ${language}`).toEqual(expect.any(String))
    }
    for (const key of new Set(Object.values(ERROR_CODE_TO_KEY))) {
      for (const [language, catalog] of Object.entries(catalogs)) expect(read(catalog, key), `${key} in ${language}`).toEqual(expect.any(String))
    }
  })

  it('name the next step in both languages for each action error of the ticket', () => {
    for (const key of NEXT_STEP_KEYS) {
      for (const [language, catalog] of Object.entries(catalogs)) {
        expect(read(catalog, key), `${key} in ${language}`).toMatch(NEXT_STEP[language as keyof typeof NEXT_STEP])
      }
    }
  })

  it('never say only that an error happened', () => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      for (const [key, text] of leaves(catalog)) if (!/(?:^|\.)(?:title|\w+Title)$/.test(key)) expect(BARE_FAILURE.test(text.trim()), `${key} in ${language}: ${text}`).toBe(false)
    }
  })
})

describe('the cause decides the sentence', () => {
  const lostConnections = [new TypeError('Failed to fetch'), new TypeError('Network request failed'), new OfflineChangeError()]

  it.each(lostConnections.map((error) => [error.message, error] as const))('reads a lost connection (%s) as no connection for each caller', (_name, error) => {
    expect(getFriendlyErrorKey(error, 'profile.editName.errorGeneric')).toBe('errors.offlineChange')
    expect(getFriendlyErrorMessage(error, translate(en), 'goals.errors.update', 'goal')).toBe('No connection. Reconnect to the internet and try again.')
    expect(getFriendlyErrorMessage(error, translate(ptBR), 'goals.errors.update', 'goal')).toBe('Sem conexão. Reconecte-se à internet e tente de novo.')
  })

  it.each([
    ['TOO_MANY_ATTEMPTS', 'Too many wrong codes. Wait a while, then try again.', 'Muitos códigos errados. Espere um pouco e tente de novo.'],
    ['CANNOT_LOG_FUTURE_DATE', 'That day has not come yet. Log the habit when it does.', 'Esse dia ainda não chegou. Registre o hábito quando ele chegar.'],
    ['AI_NO_ACTIVE_CONVERSATION', 'That conversation is no longer open. Start a new one.', 'Essa conversa não está mais aberta. Comece outra.'],
    ['MAX_API_KEYS', 'You have the maximum number of API keys. Revoke one to create another.', 'Você chegou ao número máximo de chaves de API. Revogue uma para criar outra.'],
    ['NO_PUSH_SUBSCRIPTIONS', 'No device on this account receives notifications yet. Turn on notifications in your profile.', 'Nenhum aparelho desta conta recebe notificações ainda. Ative as notificações no seu perfil.'],
  ])('gives %s its own sentence in both languages', (errorCode, english, portuguese) => {
    const error = createApiClientError(400, { error: 'raw text of the API', errorCode }, 'x')
    expect(getFriendlyErrorMessage(error, translate(en), 'errors.updateHabit')).toBe(english)
    expect(getFriendlyErrorMessage(error, translate(ptBR), 'errors.updateHabit')).toBe(portuguese)
  })

  it('tells a full limit, a lost connection and a server failure apart at the sign-in email step', () => {
    const limited = [
      { source: 'send' as const, status: 429 },
      { source: 'send' as const, status: 429, raw: { status: 429, body: { errorCode: 'RATE_LIMITED' } } },
      { source: 'send' as const, status: 400, raw: { status: 400, body: { errorCode: 'CODE_REQUEST_COOLDOWN' } } },
    ]
    for (const input of limited) expect(resolveAuthLoginErrorKey(input)).toBe('auth.errors.rateLimited')
    expect(resolveAuthLoginErrorKey({ source: 'send', raw: new TypeError('Failed to fetch') })).toBe('errors.offlineChange')
    expect(resolveAuthLoginErrorKey({ source: 'send', status: 500 })).toBe('auth.errors.sendFailed')
    const sentences = (catalog: Catalog) => new Set(['auth.errors.rateLimited', 'errors.offlineChange', 'auth.errors.sendFailed'].map(translate(catalog)))
    expect(sentences(en).size).toBe(3)
    expect(sentences(ptBR).size).toBe(3)
  })
})

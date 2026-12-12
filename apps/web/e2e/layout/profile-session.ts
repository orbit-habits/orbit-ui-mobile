import { randomUUID } from 'node:crypto'
import type { BrowserContext } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import { profileSchema, type Profile } from '@orbit/shared/types/profile'
import type { HabitTag } from '@orbit/shared/types/habit'
import { HERMETIC_SESSION_EXPIRES, mintHermeticJwt } from '../../test-support/hermetic/hermetic-session'
import type { SessionFixture } from '../../test-support/hermetic/mock-api/session-fixtures'

interface LayoutSession {
  profile?: Profile
  calendars?: UserCalendar[]
  tags?: HabitTag[]
  fixtureSession?: string
}

const sessions = new WeakMap<BrowserContext, LayoutSession>()
const classicContexts = new WeakSet<BrowserContext>()

export const classicFlowsFixture: SessionFixture = {
  path: API.config.get,
  body: { ...DEFAULT_CONFIG, features: { ...DEFAULT_CONFIG.features, orbit_guided_flows: { enabled: false, planRequirement: null } } },
}

/** The hermetic API serves the config of production, where the guided flows are on. A spec that covers the classic path on purpose pins its context to the flag off. */
export function pinClassicFlows(context: BrowserContext): void {
  classicContexts.add(context)
}

async function writeLayoutSession(context: BrowserContext, token: string, profile?: Profile): Promise<void> {
  await context.addCookies(['auth_token', 'refresh_token'].map((name) => ({
    name, value: token, domain: '127.0.0.1', path: '/', expires: HERMETIC_SESSION_EXPIRES,
    httpOnly: true, secure: true, sameSite: 'Strict' as const,
  })))
  if (profile?.language) await context.addCookies([{
    name: 'i18n_locale', value: profile.language, domain: '127.0.0.1', path: '/',
  }])
}

async function seedLayoutFixtures(session: string, fixtures: readonly SessionFixture[]): Promise<void> {
  const response = await fetch('http://127.0.0.1:5099/_test/session-fixtures', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${mintHermeticJwt(undefined, undefined, undefined, session)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fixtures }),
  })
  if (response.status !== 204) throw new Error(`Layout fixture seeding failed: ${response.status} ${await response.text()}`)
}

export async function setLayoutProfileSession(context: BrowserContext, profile: Profile, calendars?: UserCalendar[], tags?: HabitTag[]): Promise<void> {
  const classic = classicContexts.has(context)
  const fixtureSession = sessions.get(context)?.fixtureSession ?? (classic ? randomUUID() : undefined)
  if (fixtureSession) await seedLayoutFixtures(fixtureSession, [...(classic ? [classicFlowsFixture] : []), { path: API.profile.get, body: profile }])
  await writeLayoutSession(context, mintHermeticJwt(profile, calendars, tags, fixtureSession), profile)
  sessions.set(context, { profile, calendars, tags, fixtureSession })
}

export async function setLayoutFixtureSession(context: BrowserContext, fixtures: readonly SessionFixture[]): Promise<string> {
  const current = sessions.get(context) ?? {}
  const profileFixture = [...fixtures].reverse().find((fixture) => fixture.path === API.profile.get)
  const profile = profileFixture ? profileSchema.parse(profileFixture.body) : current.profile
  const session = current.fixtureSession ?? randomUUID()
  await seedLayoutFixtures(session, classicContexts.has(context) ? [classicFlowsFixture, ...fixtures] : fixtures)
  const token = mintHermeticJwt(profile, current.calendars, current.tags, session)
  await writeLayoutSession(context, token, profile)
  sessions.set(context, { ...current, profile, fixtureSession: session })
  return token
}

/** Pins the context to the flag off and seeds its session, for a spec that has no profile session of its own. */
export async function seedClassicFlows(context: BrowserContext): Promise<void> {
  pinClassicFlows(context)
  await setLayoutFixtureSession(context, [])
}

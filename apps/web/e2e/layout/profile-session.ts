import { randomUUID } from 'node:crypto'
import type { BrowserContext } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { DEFAULT_CONFIG, type AppConfig } from '@orbit/shared/types/config'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import { profileSchema, type Profile } from '@orbit/shared/types/profile'
import type { HabitTag } from '@orbit/shared/types/habit'
import { HERMETIC_SESSION_EXPIRES, mintHermeticJwt } from '../../test-support/hermetic/hermetic-session'
import { LAYOUT_API_ORIGIN } from '../support/env'
import type { SessionFixture } from '../../test-support/hermetic/mock-api/session-fixtures'

interface LayoutSession {
  profile?: Profile
  calendars?: UserCalendar[]
  tags?: HabitTag[]
  fixtureSession?: string
}

const sessions = new WeakMap<BrowserContext, LayoutSession>()
const pinnedConfigs = new WeakMap<BrowserContext, SessionFixture>()

function configWithGuidedFlows(enabled: boolean): AppConfig {
  return { ...DEFAULT_CONFIG, features: { ...DEFAULT_CONFIG.features, orbit_guided_flows: { enabled, planRequirement: null } } }
}

export const guidedFlowsConfig = configWithGuidedFlows(true)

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
  const response = await fetch(`${LAYOUT_API_ORIGIN}/_test/session-fixtures`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${mintHermeticJwt(undefined, undefined, undefined, session)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fixtures }),
  })
  if (response.status !== 204) throw new Error(`Layout fixture seeding failed: ${response.status} ${await response.text()}`)
}

export async function setLayoutProfileSession(context: BrowserContext, profile: Profile, calendars?: UserCalendar[], tags?: HabitTag[]): Promise<void> {
  const pinned = pinnedConfigs.get(context)
  const fixtureSession = sessions.get(context)?.fixtureSession ?? (pinned ? randomUUID() : undefined)
  if (fixtureSession) await seedLayoutFixtures(fixtureSession, [...(pinned ? [pinned] : []), { path: API.profile.get, body: profile }])
  await writeLayoutSession(context, mintHermeticJwt(profile, calendars, tags, fixtureSession), profile)
  sessions.set(context, { profile, calendars, tags, fixtureSession })
}

export async function setLayoutFixtureSession(context: BrowserContext, fixtures: readonly SessionFixture[]): Promise<string> {
  const current = sessions.get(context) ?? {}
  const profileFixture = [...fixtures].reverse().find((fixture) => fixture.path === API.profile.get)
  const profile = profileFixture ? profileSchema.parse(profileFixture.body) : current.profile
  const session = current.fixtureSession ?? randomUUID()
  const pinned = pinnedConfigs.get(context)
  await seedLayoutFixtures(session, pinned ? [pinned, ...fixtures] : fixtures)
  const token = mintHermeticJwt(profile, current.calendars, current.tags, session)
  await writeLayoutSession(context, token, profile)
  sessions.set(context, { ...current, profile, fixtureSession: session })
  return token
}

/** Serves a config with the guided flows on or off to the sessions of this context, and returns that config. */
export async function pinGuidedFlows(context: BrowserContext, enabled: boolean): Promise<AppConfig> {
  const config = enabled ? guidedFlowsConfig : configWithGuidedFlows(false)
  pinnedConfigs.set(context, { path: API.config.get, body: config })
  await setLayoutFixtureSession(context, [])
  return config
}

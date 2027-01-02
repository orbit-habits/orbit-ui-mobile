'use server'

import type {
  UpdateTimezoneRequest,
  SetNameRequest,
  SetLanguageRequest,
  SetAiSummaryRequest,
  SetProactiveAiRequest,
  SetMarketingEmailConsentRequest,
  SetWeekStartDayRequest,
  SetClockFormatRequest,
  SetThemePreferenceRequest,
  SetMascotMotionRequest,
  SetShowGeneralOnTodayRequest,
  UserDataExport,
} from '@orbit/shared'
import { notionAuthorizeRequestSchema, notionAuthorizationSchema, notionCallbackRequestSchema, type NotionAuthorizeRequest, type NotionCallbackRequest } from '@orbit/shared/types/notion-connection'
import { API } from '@orbit/shared/api'
import { serverAuthFetch, serverAuthMutate } from '@/lib/server-fetch'
import { wrapServerAction, type ServerActionResult } from './action-result'

export async function updateName(
  data: SetNameRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.name, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateTimezone(
  data: UpdateTimezoneRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.timezone, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateLanguage(
  data: SetLanguageRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.language, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateAiSummary(
  data: SetAiSummaryRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.aiSummary, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateProactiveAi(
  data: SetProactiveAiRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.proactiveAi, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateMarketingConsent(
  data: SetMarketingEmailConsentRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.marketingConsent, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateWeekStartDay(
  data: SetWeekStartDayRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.weekStartDay, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateClockFormat(
  data: SetClockFormatRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.clockFormat, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateThemePreference(
  data: SetThemePreferenceRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.themePreference, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateMascotMotion(
  data: SetMascotMotionRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.mascotMotion, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function updateShowGeneralOnToday(
  data: SetShowGeneralOnTodayRequest,
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.showGeneralOnToday, {
    method: 'PUT',
    body: JSON.stringify(data),
  }, intendedAccountId))
}

export async function completeOnboarding(
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.onboarding, {
    method: 'PUT',
  }, intendedAccountId))
}

export async function resetAccount(
  intendedAccountId: string | null,
): Promise<ServerActionResult<void>> {
  return wrapServerAction(() => serverAuthMutate(API.profile.reset, {
    method: 'POST',
  }, intendedAccountId))
}

export async function exportUserData(): Promise<ServerActionResult<UserDataExport>> {
  return wrapServerAction(() => serverAuthFetch<UserDataExport>(API.profile.export, {
    method: 'GET',
  }))
}

export async function authorizeNotion(input: NotionAuthorizeRequest, intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate(API.connections.notionAuthorize, {
    method: 'POST', body: JSON.stringify(notionAuthorizeRequestSchema.parse(input)),
  }, intendedAccountId, notionAuthorizationSchema))
}

export async function completeNotion(input: NotionCallbackRequest, intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate<void>(API.connections.notionCallback, {
    method: 'POST', body: JSON.stringify(notionCallbackRequestSchema.parse(input)),
  }, intendedAccountId))
}

export async function disconnectNotion(intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate<void>(API.connections.notion, {
    method: 'DELETE',
  }, intendedAccountId))
}

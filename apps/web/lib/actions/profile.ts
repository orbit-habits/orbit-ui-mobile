'use client'

import * as serverActions from '@/app/actions/profile'
import { bindServerAction } from '@/lib/client-action'

export const updateName = bindServerAction(serverActions.updateName)
export const updateTimezone = bindServerAction(serverActions.updateTimezone)
export const updateLanguage = bindServerAction(serverActions.updateLanguage)
export const updateAiSummary = bindServerAction(serverActions.updateAiSummary)
export const updateProactiveAi = bindServerAction(serverActions.updateProactiveAi)
export const updateMarketingConsent = bindServerAction(serverActions.updateMarketingConsent)
export const updateWeekStartDay = bindServerAction(serverActions.updateWeekStartDay)
export const updateClockFormat = bindServerAction(serverActions.updateClockFormat)
export const updateThemePreference = bindServerAction(serverActions.updateThemePreference)
export const updateMascotMotion = bindServerAction(serverActions.updateMascotMotion)
export const updateShowGeneralOnToday = bindServerAction(serverActions.updateShowGeneralOnToday)
export const completeOnboarding = bindServerAction(serverActions.completeOnboarding)
export const resetAccount = bindServerAction(serverActions.resetAccount, 'reject')
export const exportUserData = bindServerAction(serverActions.exportUserData)

export const authorizeNotion = bindServerAction(serverActions.authorizeNotion)
export const completeNotion = bindServerAction(serverActions.completeNotion)
export const disconnectNotion = bindServerAction(serverActions.disconnectNotion)

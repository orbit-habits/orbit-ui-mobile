import type { ColorScheme } from '../theme'
import type { AgentPolicyDenial } from '../types/ai'
import {
  extractBackendError,
  extractBackendErrorCode,
  extractBackendStatus,
} from './error-utils'

export type UpgradeEntitlementRequirement = 'pro'
export type UpgradeEntitlementMode = 'redirect' | 'mixed'

export interface UpgradeAccessSnapshot {
  hasProAccess: boolean
  isLifetimePro?: boolean | null
  subscriptionInterval?: string | null
}

export interface UpgradeEntitlementResolution {
  shouldUpgrade: boolean
  requirement: UpgradeEntitlementRequirement | null
  reason: string | null
}

export interface UpgradeDenialInput {
  status?: number | null
  code?: string | null
  reason?: string | null
}

export const DEFAULT_FREE_COLOR_SCHEME: ColorScheme = 'orange'

function normalizeRequirement(
  requirement: string | null | undefined,
): UpgradeEntitlementRequirement | null {
  if (!requirement) return null

  const normalized = requirement.trim().toLowerCase()
  if (normalized === 'pro' || normalized === 'premium') {
    return 'pro'
  }
  if (
    normalized === 'yearlypro' ||
    normalized === 'yearly_pro' ||
    normalized === 'yearly-pro' ||
    normalized === 'yearly'
  ) {
    return 'pro'
  }

  return null
}

export function canAccessEntitlement(
  profile: UpgradeAccessSnapshot | null | undefined,
  requirement: UpgradeEntitlementRequirement | null | undefined,
): boolean {
  return !requirement || !!profile?.hasProAccess
}

export function resolveAccessibleColorScheme(
  _colorScheme: string | null | undefined,
  _hasProAccess: boolean,
): ColorScheme {
  return DEFAULT_FREE_COLOR_SCHEME
}

function inferRequirementFromReason(reason: string | null | undefined): UpgradeEntitlementRequirement | null {
  if (!reason) return null

  const normalized = reason.trim()
  const parts = normalized.split(':')
  const explicitRequirement = normalizeRequirement(parts.at(-1))
  if (explicitRequirement) {
    return explicitRequirement
  }

  const lowerReason = normalized.toLowerCase()
  if (lowerReason.includes('yearly')) {
    return 'pro'
  }
  if (
    lowerReason.includes('plan_required') ||
    lowerReason.includes('feature_plan_required') ||
    lowerReason.includes('premium') ||
    lowerReason.includes('pro')
  ) {
    return 'pro'
  }

  return null
}

export function resolveUpgradeEntitlementDenial(
  input: UpgradeDenialInput,
): UpgradeEntitlementResolution {
  if (input.code?.trim().toUpperCase() === 'HABIT_LIMIT_REACHED') {
    return { shouldUpgrade: false, requirement: null, reason: input.reason?.trim() ?? null }
  }
  const requirement = inferRequirementFromReason(input.reason) ?? normalizeRequirement(input.code)
  const normalizedCode = input.code?.trim().toUpperCase() ?? null
  const normalizedReason = input.reason?.trim() ?? null

  if (requirement) {
    return {
      shouldUpgrade: true,
      requirement,
      reason: normalizedReason,
    }
  }

  if (normalizedCode === 'PAY_GATE') {
    return {
      shouldUpgrade: true,
      requirement: 'pro',
      reason: normalizedReason,
    }
  }

  if (input.status === 403 && normalizedReason) {
    const lowerReason = normalizedReason.toLowerCase()
    if (
      lowerReason.includes('premium') ||
      lowerReason.includes('pro') ||
      lowerReason.includes('yearly') ||
      lowerReason.includes('plan required') ||
      lowerReason.includes('upgrade')
    ) {
      return {
        shouldUpgrade: true,
        requirement: 'pro',
        reason: normalizedReason,
      }
    }
  }

  return {
    shouldUpgrade: false,
    requirement: null,
    reason: normalizedReason,
  }
}

export function resolveUpgradeEntitlementFromError(
  error: unknown,
): UpgradeEntitlementResolution {
  return resolveUpgradeEntitlementDenial({
    status: extractBackendStatus(error) ?? null,
    code: extractBackendErrorCode(error) ?? null,
    reason: extractBackendError(error) ?? null,
  })
}

export function resolveUpgradeEntitlementFromPolicyDenial(
  denial: Pick<AgentPolicyDenial, 'reason'> | null | undefined,
): UpgradeEntitlementResolution {
  return resolveUpgradeEntitlementDenial({
    reason: denial?.reason ?? null,
  })
}

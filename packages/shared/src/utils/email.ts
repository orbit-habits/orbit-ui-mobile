export function isValidEmail(value: string): boolean {
  const email = value.trim()
  if (!email || email.includes(' ')) return false

  const parts = email.split('@')
  if (parts.length !== 2) return false

  const [localPart, domainPart] = parts
  if (!localPart || !domainPart) return false
  if (localPart.includes('..') || domainPart.includes('..')) return false
  if (domainPart.startsWith('.') || domainPart.endsWith('.')) return false

  const domainSegments = domainPart.split('.')
  if (domainSegments.length < 2) return false
  if (domainSegments.some(segment => segment.length === 0)) return false

  return true
}

const COMMON_EMAIL_DOMAINS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.br', 'icloud.com', 'live.com', 'uol.com.br', 'bol.com.br', 'terra.com.br'] as const

const REAL_DOMAINS_NEAR_COMMON_ONES = new Set(['mail.com', 'email.com', 'ymail.com', 'pop.com.br', 'oi.com.br'])

const MAX_DOMAIN_DISTANCE = 2

function optimalStringAlignmentDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i]![j] = Math.min(rows[i]![j]!, rows[i - 2]![j - 2]! + 1)
    }
  }
  return rows[a.length]![b.length]!
}

/**
 * The address with a common mail domain in place of one that is one or two letters away, such as maria@gmail.con.
 * It only offers: the person chooses, and the typed address stays valid. A common, a far or an invalid address gets null.
 * Precedent: https://github.com/mailcheck/mailcheck
 */
export function suggestEmailDomain(value: string): string | null {
  if (!isValidEmail(value)) return null
  const [localPart, typedDomain] = value.trim().split('@') as [string, string]
  const domain = typedDomain.toLowerCase()
  if ((COMMON_EMAIL_DOMAINS as readonly string[]).includes(domain) || REAL_DOMAINS_NEAR_COMMON_ONES.has(domain)) return null
  let best: { domain: string; distance: number } | null = null
  for (const common of COMMON_EMAIL_DOMAINS) {
    const distance = optimalStringAlignmentDistance(domain, common)
    if (distance <= MAX_DOMAIN_DISTANCE && (!best || distance < best.distance)) best = { domain: common, distance }
  }
  return best ? `${localPart}@${best.domain}` : null
}

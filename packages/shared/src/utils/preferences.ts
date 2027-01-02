export function parseShowGeneralOnTodayPreference(value: string | null): boolean {
  return value === 'true'
}

export function resolveShowGeneralOnToday(accountValue: boolean | null | undefined, deviceValue: boolean): boolean {
  return accountValue ?? deviceValue
}

export function createShowGeneralOnTodayMigration() {
  const pending = new Set<string>()

  return async function migrate(
    accountId: string,
    accountValue: boolean | null | undefined,
    storage: { read: () => boolean | Promise<boolean>; clear: () => void | Promise<void> },
    save: () => Promise<void>,
  ): Promise<void> {
    if (accountValue !== null || pending.has(accountId)) return

    pending.add(accountId)
    try {
      if (!await storage.read()) return
      await save()
      await storage.clear()
    } finally {
      pending.delete(accountId)
    }
  }
}

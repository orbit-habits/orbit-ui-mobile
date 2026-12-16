import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

export interface CheckRowMarkupOptions {
  description: string
  value: string
  placement: 'inset' | 'column'
}

function renderRows(input: { labels: readonly string[]; habitName?: string; checkRows?: CheckRowMarkupOptions; listRows?: CheckRowMarkupOptions }): string {
  return execFileSync(process.execPath, ['--import', 'tsx', resolve('e2e/layout/render-settings-rows.tsx')], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, TSX_TSCONFIG_PATH: resolve('e2e/layout/tsconfig.settings-rows.json') },
  })
}

export function renderSettingsRowMarkup(labels: readonly string[], habitName?: string): string {
  return renderRows({ labels, habitName })
}

export function renderCheckRowMarkup(labels: readonly string[], options: CheckRowMarkupOptions): string {
  return renderRows({ labels, checkRows: options })
}

export function renderListRowMarkup(labels: readonly string[], options: CheckRowMarkupOptions): string {
  return renderRows({ labels, listRows: options })
}

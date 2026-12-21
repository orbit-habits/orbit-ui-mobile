import type { Page } from '@playwright/test'

type TapSpan = {
  transaction: string
  start_timestamp: number
  timestamp: number
  request?: { url?: string }
  contexts: { trace: { data: Record<string, unknown> } }
}

/** The `ui.tap.response` spans that a page sends through the real `/monitoring` route, each with the text of its envelope. */
export function tapSpansOf(page: Page) {
  const sent: { envelope: string; span: TapSpan }[] = []
  page.on('response', (response) => {
    const envelope = response.request().postData() ?? ''
    if (new URL(response.url()).pathname !== '/monitoring' || !response.ok()) return
    for (const line of envelope.split('\n')) {
      if (line.includes('"transaction":"ui.tap.response"') && line.includes('"spans"')) sent.push({ envelope, span: JSON.parse(line) as TapSpan })
    }
  })
  return sent
}

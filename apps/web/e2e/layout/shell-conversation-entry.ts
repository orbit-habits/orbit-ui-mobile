import { expect, type Page } from '@playwright/test'

const PAGE_CONTENT = '[data-shell-page-content]'

const PENDING_REGION = '[role="progressbar"], [aria-busy="true"]'

/** The page content draws on the first frame, and the entry to the conversation (Orbit) only exists after the skeleton, so wait for every pending region. */
export async function waitForSettledAiStack(page: Page) {
  await expect(page.locator(PAGE_CONTENT).first()).toBeVisible()
  await expect(page.locator(PENDING_REGION)).toHaveCount(0)
}

export function getShellConversationEntry(page: Page, _width: number, messages: {
  shell: { conversationEntry: { open: string } }
}) {
  return page.getByRole('button', { name: messages.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first()
}

/** Orbit walks on a narrow page, so its press button never rests and a pointer click waits for ever. The press is sent to the button itself. The wide menu row rests, so a real click stays. */
export async function openShellConversation(page: Page, width: number, messages: Parameters<typeof getShellConversationEntry>[2]) {
  const entry = getShellConversationEntry(page, width, messages)
  if (width >= 1024) await entry.click()
  else await entry.dispatchEvent('click')
}

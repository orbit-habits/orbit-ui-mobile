import { expect, type Page } from '@playwright/test'

const PAGE_CONTENT = '[data-shell-page-content]'

const PENDING_REGION = '[role="progressbar"], [aria-busy="true"]'

/** The page content draws on the first frame, and the entry to the conversation (Orbit) only exists after the skeleton, so wait for every pending region. */
export async function waitForSettledAstraStack(page: Page) {
  await expect(page.locator(PAGE_CONTENT).first()).toBeVisible()
  await expect(page.locator(PENDING_REGION)).toHaveCount(0)
}

export function getShellConversationEntry(page: Page, _width: number, messages: {
  shell: { astraButton: { open: string } }
}) {
  return page.getByRole('button', { name: messages.shell.astraButton.open, exact: true }).filter({ visible: true }).first()
}

import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { act, fireEvent, screen } from '@testing-library/react'

export async function chooseApiKeyCreation(label: string, createLabel = 'profile.apiKeys.create') {
  fireEvent.click(screen.getByRole('button', { name: createLabel }))
  await waitForLazyContent()
  fireEvent.click(await screen.findByRole('menuitem', { name: label }))
}

interface KeyCreationMessages {
  common: { continue: string; never: string }
  orbitMcp: { keyName: string; permReadOnly: string; permReadWrite: string }
  profile: { apiKeys: { scopes: { readHabits: string; writeHabits: string } } }
}

/** A press on a create button of the dock opens the one-question flow. */
export function openApiKeyCreation(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
}

/** Answers the name, the access, the scopes of a scoped key and the expiry question. The last answer creates the key. */
export async function walkApiKeyCreation(messages: KeyCreationMessages, { name = 'Personal key', readOnly = false, scopes }: { name?: string; readOnly?: boolean; scopes?: readonly ('readHabits' | 'writeHabits')[] } = {}) {
  fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
  fireEvent.click(screen.getByRole('radio', { name: readOnly ? messages.orbitMcp.permReadOnly : messages.orbitMcp.permReadWrite }))
  if (scopes) {
    for (const scope of scopes) fireEvent.click(screen.getByRole('checkbox', { name: messages.profile.apiKeys.scopes[scope] }))
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
  }
  await act(async () => { fireEvent.click(screen.getByRole('radio', { name: messages.common.never })) })
}

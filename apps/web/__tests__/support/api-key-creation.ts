import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { fireEvent, screen } from '@testing-library/react'

export async function chooseApiKeyCreation(label: string, createLabel = 'profile.apiKeys.create') {
  fireEvent.click(screen.getByRole('button', { name: createLabel }))
  await waitForLazyContent()
  fireEvent.click(await screen.findByRole('menuitem', { name: label }))
}

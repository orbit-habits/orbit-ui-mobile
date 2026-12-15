import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { SmokeDomPage, type SmokeDomLocator } from '@/__tests__/support/smoke-dom'
import { createSmokeHabit } from '@/e2e/support/smoke-adapters'

vi.mock('@playwright/test', async () => {
  const { expectSmokeDom } = await import('@/__tests__/support/smoke-dom')
  return { test: vi.fn(), expect: expectSmokeDom }
})

const CREATE_CLICKED = 'smoke adapter reached the create button'

class StopAtCreateButton extends SmokeDomPage {
  override async checkpoint(target: SmokeDomLocator) {
    await super.checkpoint(target)
    if (target.description.startsWith('first button')) throw new Error(CREATE_CLICKED)
  }
}

// WHY: A streamed Suspense segment keeps a hidden copy of the list until React reveals it https://playwright.dev/docs/locators#matching-only-visible-elements
function renderTodayWithStreamedCopy(copyIsHidden: boolean) {
  const list = `<fieldset data-habit-list="" aria-label="${en.habits.sectionLabel}"></fieldset>`
  document.body.innerHTML = `<main>${list}<button>${en.nav.createHabit}</button></main>`
  const segment = document.createElement('div')
  segment.hidden = copyIsHidden
  segment.id = 'S:0'
  segment.innerHTML = list
  document.body.append(segment)
}

afterEach(() => { document.body.innerHTML = '' })

describe('createSmokeHabit with a second copy of the habit list in the document', () => {
  it('goes on to the create button when the second copy is hidden', async () => {
    renderTodayWithStreamedCopy(true)
    expect(document.querySelectorAll('[data-habit-list]')).toHaveLength(2)

    await expect(createSmokeHabit(new StopAtCreateButton() as unknown as Page, 'Smoke hidden copy'))
      .rejects.toThrow(CREATE_CLICKED)
  })

  it('throws a strict mode violation when the second copy is visible', async () => {
    renderTodayWithStreamedCopy(false)

    await expect(createSmokeHabit(new StopAtCreateButton() as unknown as Page, 'Smoke visible copy'))
      .rejects.toThrow('strict mode violation: [data-habit-list] visible=true resolved to 2 elements')
  })
})

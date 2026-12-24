import { act, fireEvent, isInaccessible, queryAllByRole, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import type { Page, Response } from '@playwright/test'

type Role = Parameters<Page['getByRole']>[0]
type RoleOptions = Parameters<Page['getByRole']>[1]

function roleMatches(root: HTMLElement, role: Role, options?: RoleOptions) {
  const name = typeof options?.name === 'string' && !options.exact
    ? new RegExp(options.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    : options?.name
  return queryAllByRole(root, role, { name })
}

/** Playwright fails a locator that resolves to more than one element at once, without a retry. https://playwright.dev/docs/locators#strictness */
export class StrictModeViolation extends Error {}

/** Playwright's visible test without layout: connected, and no element up the tree is hidden or display none, nor the element visibility hidden. https://playwright.dev/docs/actionability#visible */
function rendered(element: HTMLElement): boolean {
  if (!element.isConnected || getComputedStyle(element).visibility === 'hidden') return false
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || getComputedStyle(node).display === 'none') return false
  }
  return true
}

export class SmokeDomLocator {
  constructor(readonly page: SmokeDomPage, readonly description: string,
    readonly matches: () => HTMLElement[]) {}

  element(): HTMLElement {
    const matches = this.matches()
    if (matches.length > 1) throw new StrictModeViolation(`strict mode violation: ${this.description} resolved to ${matches.length} elements`)
    if (matches.length !== 1) throw new Error(`Actual rendered DOM has ${matches.length} matches for ${this.description}`)
    return matches[0]!
  }

  locator(selector: string) {
    return new SmokeDomLocator(this.page, selector, () => Array.from(this.element().querySelectorAll(selector)))
  }

  getByRole(role: Role, options?: RoleOptions) {
    return new SmokeDomLocator(this.page, `${role} ${String(options?.name)}`,
      () => roleMatches(this.element(), role, options))
  }

  getByTestId(testId: string) { return this.locator(`[data-testid="${testId}"]`) }

  or(other: SmokeDomLocator) {
    return new SmokeDomLocator(this.page, `${this.description} or ${other.description}`,
      () => [...new Set([...this.matches(), ...other.matches()])])
  }

  first() {
    return new SmokeDomLocator(this.page, `first ${this.description}`, () => this.matches().slice(0, 1))
  }

  filter({ has, visible }: { has?: SmokeDomLocator; visible?: boolean }) {
    const described = [this.description, has ? `containing ${has.description}` : '', visible === undefined ? '' : `visible=${visible}`]
    return new SmokeDomLocator(this.page, described.filter(Boolean).join(' '),
      () => this.matches().filter((element) =>
        (!has || has.matches().some((child) => element !== child && element.contains(child))) &&
        (visible === undefined || rendered(element) === visible)))
  }

  async isVisible() {
    if (!this.matches().length) return false
    const element = this.element()
    return element.isConnected && !isInaccessible(element)
  }

  async fill(value: string) {
    await this.page.checkpoint(this)
    const element = await waitFor(() => this.element())
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) throw new Error('fill requires a text control')
    expect(element).toBeEnabled()
    await act(async () => { fireEvent.change(element, { target: { value } }) })
  }

  async click() {
    await this.page.checkpoint(this)
    const element = await waitFor(() => this.element())
    expect(element).toBeEnabled()
    expect(element).not.toHaveAttribute('aria-disabled', 'true')
    await act(async () => { fireEvent.click(element) })
  }

  async dispatchEvent(type: string) {
    await this.page.checkpoint(this)
    const element = await waitFor(() => this.element())
    await act(async () => { fireEvent(element, new Event(type, { bubbles: true, cancelable: true })) })
  }

  async getAttribute(name: string) { return this.element().getAttribute(name) }
}

export class SmokeDomPage {
  readonly handlers: { locator: SmokeDomLocator; run: (locator: SmokeDomLocator) => Promise<void> }[] = []
  private handling = false
  respond?: (response: Response) => void
  private onReload = async () => {}

  constructor(readonly currentPath: () => string = () => '/') {}

  setReload(action: () => Promise<void>) { this.onReload = action }

  locator(selector: string) {
    return new SmokeDomLocator(this, selector, () => Array.from(document.querySelectorAll(selector)))
  }

  getByRole(role: Role, options?: RoleOptions) {
    return new SmokeDomLocator(this, `${role} ${String(options?.name)}`,
      () => roleMatches(document.body, role, options))
  }

  getByTestId(testId: string) { return this.locator(`[data-testid="${testId}"]`) }

  async addLocatorHandler(locator: SmokeDomLocator, run: (locator: SmokeDomLocator) => Promise<void>) {
    this.handlers.push({ locator, run })
  }

  async checkpoint(target: SmokeDomLocator) {
    if (!this.handling) {
      this.handling = true
      try {
        for (const handler of this.handlers) {
          if (!handler.locator.matches().length) continue
          await handler.run(handler.locator)
          await waitFor(() => expect(handler.locator.matches()).toHaveLength(0))
        }
      } finally {
        this.handling = false
      }
    }
    const dialogs = queryAllByRole(document.body, 'dialog')
    if (dialogs.some((dialog) => !target.matches().some((element) => dialog.contains(element)))) {
      throw new Error(`An undismissed dialog blocks the smoke action: ${dialogs.map((dialog) => `${dialog.getAttribute('aria-label') ?? dialog.getAttribute('aria-labelledby') ?? ''} <${dialog.tagName.toLowerCase()} ${dialog.className}> ${dialog.textContent.slice(0, 80)}`).join(' | ')}`)
    }
  }

  async waitForResponse(predicate: (response: Response) => boolean) {
    return new Promise<Response>((resolve) => {
      this.respond = (response) => { if (predicate(response)) resolve(response) }
    })
  }

  async waitForURL(pattern: RegExp) { await waitFor(() => expect(this.currentPath()).toMatch(pattern)) }

  async reload() { await this.onReload() }
}

export function expectSmokeDom(subject: unknown) {
  if (subject instanceof SmokeDomPage) return {
    not: { toHaveURL: (pattern: RegExp) => waitFor(() => expect(subject.currentPath()).not.toMatch(pattern)) },
  }
  if (typeof subject === 'function') return {
    toPass: (options?: { timeout?: number }) => waitFor(async () => { await subject() }, options),
  }
  if (!(subject instanceof SmokeDomLocator)) return expect(subject)
  const check = async (assert: () => void, options?: { timeout?: number }) => {
    await subject.page.checkpoint(subject)
    let violation: StrictModeViolation | undefined
    await waitFor(() => {
      try { assert() } catch (error) {
        if (!(error instanceof StrictModeViolation)) throw error
        violation = error
      }
    }, { timeout: 5000, ...options })
    if (violation) throw violation
  }
  return {
    toBeVisible: (options?: { timeout?: number }) => check(() => expect(rendered(subject.element())).toBe(true), options),
    toBeEnabled: () => check(() => {
      expect(subject.element()).toBeEnabled()
      expect(subject.element()).not.toHaveAttribute('aria-disabled', 'true')
    }),
    toBeHidden: () => check(() => expect(subject.matches().filter((element) => element.isConnected)).toHaveLength(0)),
    toBeAttached: (options?: { timeout?: number }) => check(() => expect(subject.element().isConnected).toBe(true), options),
    toHaveAttribute: (name: string, value: string) => check(() => expect(subject.element()).toHaveAttribute(name, value)),
    not: { toHaveAttribute: (name: string, value: string) => check(() => expect(subject.element()).not.toHaveAttribute(name, value)) },
  }
}

/** Moves focus to the composer input of the conversation, not the hidden shell composer. */
export function focusComposerInput(): void {
  document.querySelector<HTMLElement>('[data-shell-conversation] [data-composer-input]:not([disabled])')?.focus()
}

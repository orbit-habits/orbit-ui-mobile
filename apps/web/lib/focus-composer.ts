/** Moves focus to the composer input of the conversation, not the hidden shell composer. A block that closes calls this so the keyboard user lands on the next control. */
export function focusComposerInput(): void {
  document.querySelector<HTMLElement>('[data-shell-conversation] [data-composer-input]:not([disabled])')?.focus()
}

/** Where the keyboard stands in an open conversation: on its field, or on the layer itself while the conversation still opens. */
export function getConversationFocusTarget(conversation: HTMLElement): HTMLElement {
  if (conversation.querySelector('[data-conversation-opening]')) return conversation
  return conversation.querySelector<HTMLElement>('[data-composer-input]:not([disabled])')
    ?? conversation.querySelector<HTMLElement>('[data-composer-root]')
    ?? conversation.querySelector<HTMLElement>('button:not([disabled])')
    ?? conversation
}

/** Gives the keyboard to the field when the conversation is there, unless the person moved it already. */
export function focusOpenedConversation() {
  const conversation = document.querySelector<HTMLElement>('[data-shell-conversation]')
  if (!conversation || (document.activeElement !== conversation && document.activeElement !== document.body)) return
  getConversationFocusTarget(conversation).focus({ preventScroll: true })
}

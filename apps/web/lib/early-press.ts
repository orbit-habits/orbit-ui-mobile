/** A press on the first slide that the server sent: its main button, or the other one under it. */
export type FirstSlidePress = 'continue' | 'other'

declare global {
  interface Window { __orbitFirstSlidePresses?: FirstSlidePress[] }
}

/**
 * Runs in the head, before the first slide and the sign-in arrive as HTML and before their scripts. It keeps each press on the first slide
 * until the flow replays it. A native email submit would lose `returnUrl`, so the form holds the last submission until React takes over.
 */
// WHY: a server-drawn page takes presses before hydration, and React does not replay a press that came before its scripts: https://web.dev/articles/rendering-on-the-web#rehydration-issues
export const EARLY_PRESS_SCRIPT = `(function(){if(window.__orbitFirstSlidePresses)return;var presses=window.__orbitFirstSlidePresses=[];document.addEventListener('click',function(event){var target=event.target;var button=target&&target.closest?target.closest('[data-first-slide] button'):null;if(!button)return;var variant=button.closest('[data-first-slide-variant]');presses.push(variant&&variant.querySelector('button')===button?'continue':'other')},true);document.addEventListener('submit',function(event){var form=event.target;if(form&&form.id==='login-email-form'){event.preventDefault();if(!form.__orbitReady)form.__orbitSubmittedEmail=form.elements.email.value}},true)})()`

export function readFirstSlidePresses(): FirstSlidePress[] {
  return typeof window === 'undefined' ? [] : [...(window.__orbitFirstSlidePresses ?? [])]
}

export function clearFirstSlidePresses() {
  if (typeof window !== 'undefined' && window.__orbitFirstSlidePresses) window.__orbitFirstSlidePresses.length = 0
}

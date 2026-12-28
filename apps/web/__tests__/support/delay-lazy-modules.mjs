export const LAZY_IMPORT_DELAY_MS = 1500

/**
 * Component modules that product code loads with `dynamic(`, `lazy(` or `import(`, relative to `components/`.
 * A module that product code also imports statically stays in when a test can still load it lazily.
 * `lazy-module-delay-coverage.test.ts` names each lazy module that stays out, with its reason.
 */
export const LAZY_COMPONENT_MODULES = [
  'ui/dropdown-menu-content',
  'habits/selection-tray',
  'ui/confirm-sheet',
  'ui/toast',
  'chat/prompt-library',
  'chat/habit-suggestion-editor',
  'referral/referral-drawer',
  'habits/create-habit-modal',
  'habits/edit-habit-modal',
  'habits/reschedule-sheet',
  'habits/skip-to-day-sheet',
  'habits/skip-question-sheet',
  'habits/habit-list/move-parent-controller',
  'habits/habit-list/confirm-dialogs',
  'onboarding/onboarding-flow',
  'chat/conversation',
  'shell/composer',
  'desktop-release-shell',
  'command/command-palette-dialog',
  'gamification/celebration-item',
  'milestone-share/milestone-share-view',
  'share/share-card-sheet',
  'advanced/advanced-sections',
  'habits/habit-list/habit-drill',
  'habits/habit-list/sortable-list',
  'desktop-window-bar-frame',
  'profile/profile-rows',
  'pro/prompt-moment-page',
  'today/today-returning',
  'ui/trial-paused',
  'shell/kept-checks-sync',
]

/**
 * Makes the import of each lazy component module cost more than the 1000 ms default findBy budget, so a test that finds
 * lazy content without `waitForLazyContent` fails on every run and not only on a slow runner.
 * The delay shares the first source line, so line numbers and coverage stay the same.
 * It uses `node:timers/promises`, because a delay on the global `setTimeout` is frozen by `vi.useFakeTimers()`.
 */
export function delayLazyModules() {
  const suffixes = LAZY_COMPONENT_MODULES.map((name) => `/components/${name}.tsx`)
  return {
    name: 'delay-lazy-modules',
    enforce: 'pre',
    transform(source, moduleId) {
      const path = moduleId.split('?')[0].replaceAll('\\', '/')
      if (!suffixes.some((suffix) => path.endsWith(suffix))) return
      return `await (await import("node:timers/promises")).setTimeout(${LAZY_IMPORT_DELAY_MS}); ${source}`
    },
  }
}

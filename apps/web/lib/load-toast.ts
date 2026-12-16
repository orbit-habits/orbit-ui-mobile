/** Loads the toast module from one import() site, so webpack emits one toast chunk and not two near-identical ones. */
export function loadToast() {
  return import('@/components/ui/toast')
}

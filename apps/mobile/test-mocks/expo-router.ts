const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  navigate: () => undefined,
  dismissAll: () => undefined,
  canGoBack: () => true,
  setParams: () => undefined,
}

export { router }
export const useRouter = () => router
export const usePathname = () => '/'
export const useSegments = () => []
export const useLocalSearchParams = () => ({})
export const useGlobalSearchParams = () => ({})
export const useRootNavigationState = () => ({ key: 'root' })
export const useIsFocused = () => true
export const useFocusEffect = () => undefined

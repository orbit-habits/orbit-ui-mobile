import { setNameRequestSchema, type Profile } from '../types/profile'
import { getFriendlyErrorMessage } from '../utils/error-utils'
import type { StateHook } from './state-adapter'

type EditNameStateHook = StateHook

interface EditNameControllerAdapters {
  useEditState: EditNameStateHook
  useDismissGuard: (options: { isDirty: boolean; onDismiss: () => void }) => {
    showDiscardDialog: boolean
    requestDismiss: () => void
    confirmDismiss: () => void
    cancelDismiss: () => void
  }
}

export function createUseEditNameController({
  useEditState,
  useDismissGuard,
}: EditNameControllerAdapters) {
  return function useEditNameController({
    open,
    profile,
    patchProfile,
    onClose,
    t,
    onForget,
    isSignedOutFailure,
  }: {
    open: boolean
    profile: Profile | undefined
    patchProfile: (patch: Partial<Profile>) => void
    onClose: () => void
    t: (key: string, values?: Record<string, string | number | Date>) => string
    onForget?: () => void
    isSignedOutFailure?: (err: Error) => boolean
  }) {
    const [name, setName] = useEditState(() => profile?.name ?? '')
    const [initialName, setInitialName] = useEditState(() => profile?.name ?? '')
    const [error, setError] = useEditState('')
    const [errorOnField, setErrorOnField] = useEditState(false)
    const [focusRequest, setFocusRequest] = useEditState(0)
    const [prevOpen, setPrevOpen] = useEditState(open)
    if (open !== prevOpen) {
      setPrevOpen(open)
      if (open) {
        setName(profile?.name ?? '')
        setInitialName(profile?.name ?? '')
        setError('')
      }
    }

    const dismiss = useDismissGuard({ isDirty: name !== initialName, onDismiss: () => { onForget?.(); onClose() } })

    function handleNameChange(value: string) {
      setName(value)
      if (error) setError('')
    }

    function validateAndSave(mutate: (nextName: string) => void) {
      const parsed = setNameRequestSchema.safeParse({ name })
      if (!parsed.success) {
        setError(name.trim().length === 0 ? t('profile.editName.required') : t('profile.editName.tooLong'))
        setErrorOnField(true)
        setFocusRequest((request) => request + 1)
        return
      }
      mutate(parsed.data.name)
    }

    return {
      name,
      initialName,
      error,
      fieldError: errorOnField ? error : '',
      saveError: errorOnField ? '' : error,
      focusRequest,
      word: name.trim() || t('profile.editName.title'),
      dismiss,
      handleNameChange,
      validateAndSave,
      requestDismiss: (isPending: boolean) => {
        if (!isPending) dismiss.requestDismiss()
      },
      mutationCallbacks: {
        onMutate: (nextName: string) => {
          const previous = profile?.name
          patchProfile({ name: nextName })
          return { previous }
        },
        onSuccess: () => {
          onForget?.()
          onClose()
        },
        onError: (err: Error, _nextName: string, context: { previous: string | undefined } | undefined) => {
          if (context?.previous !== undefined) {
            patchProfile({ name: context.previous })
          }
          if (isSignedOutFailure?.(err)) return
          setErrorOnField(false)
          setError(getFriendlyErrorMessage(err, t, 'profile.editName.errorGeneric', 'generic'))
        },
      },
    }
  }
}

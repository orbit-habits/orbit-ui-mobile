import type { HabitSuggestionDraft } from '../types/habit-suggestions'
import type { HabitDetail, NormalizedHabit, UpdateHabitRequest } from '../types/habit'
import type { HabitFormValidationContext } from '../utils/habit-form-helpers'
import type { buildUpdateHabitRequest as BuildUpdateHabitRequest } from '../utils/habit-request-builders'
import {
  buildValidatedEditHabitRequest,
  hydrateEditHabitRelationships,
  syncEditHabitSessionPrefill,
  type EditRelationshipRefs,
  type HabitFormMode,
} from '../utils/habit-form-state'
import type { HabitFormData } from '../validation'

type EffectRunner = (effect: () => void | (() => void), deps?: readonly unknown[]) => void

export function createUseTrackedEditTagSelection({
  useMemo,
}: {
  useMemo: <T>(factory: () => T, deps: readonly unknown[]) => T
}) {
  return function useTrackedEditTagSelection<TTags extends {
    toggleTag: (tagId: string) => void
    createAndSelectTag: (createTag: (name: string, color: string) => Promise<string | null>) => Promise<void>
    acceptSuggestedTag: (
      suggestion: { id: string | null; name: string; color: string; isExisting: boolean },
      createTag: (name: string, color: string) => Promise<string | null>,
    ) => Promise<void>
    deleteTag: (tagId: string, deleteTagFn: (id: string) => Promise<void>) => Promise<void>
    setNewTagName: (name: string) => void
    setNewTagColor: (color: string) => void
    setShowNewTag: (show: boolean) => void
  }>(
    tags: TTags,
    touchedRef: { current: { tagIds: boolean } },
  ): TTags {
    return useMemo(
      () => ({
        ...tags,
        toggleTag: (tagId: string) => {
          touchedRef.current.tagIds = true
          tags.toggleTag(tagId)
        },
        createAndSelectTag: async (createTag) => {
          touchedRef.current.tagIds = true
          await tags.createAndSelectTag(createTag)
        },
        acceptSuggestedTag: async (suggestion) => {
          touchedRef.current.tagIds = true
          await tags.acceptSuggestedTag(suggestion, (name, color) => {
            tags.setNewTagName(name)
            tags.setNewTagColor(color)
            tags.setShowNewTag(true)
            return Promise.resolve(null)
          })
        },
        deleteTag: async (tagId, deleteTagFn) => {
          touchedRef.current.tagIds = true
          await tags.deleteTag(tagId, deleteTagFn)
        },
      }),
      [tags, touchedRef],
    )
  }
}

export function createUseEditHabitSessionSync({
  useRef,
  useEffect,
  useLayoutEffect,
}: {
  useRef: <T>(initial: T) => { current: T }
  useEffect: EffectRunner
  useLayoutEffect: EffectRunner
}) {
  return function useEditHabitSessionSync({
    open,
    habit,
    habitDetail,
    initialSuggestion,
    sessionHabitId,
    relationshipFieldsLoaded,
    relationshipFieldsTouchedRef,
    tags,
    isFormDirty,
    currentSlipAlertEnabled,
    getHasItemType,
    isOneTime,
    originalEndDate,
    reminderTimes,
    selectedGoalIds,
    initialGoalIds,
    initialTagIds,
    isSlipAlertDirty,
    buildUpdateRequest,
    onHabitChanged,
    resetModeDrafts,
    resetForm,
    resetSlipAlertField,
    applyMode,
    setOriginalEndDate,
    setReminderTimes,
    setSelectedGoalIds,
    setInitialTagIds,
    setInitialGoalIds,
    setInitialReminderTimes,
    triggerValidation,
    openInvalidText,
    validateAll,
    getRawValues,
    prepareParent,
    onReminderEnabled,
    setSaveError,
  }: {
    open: boolean
    habit: NormalizedHabit | null
    habitDetail: HabitDetail | undefined
    initialSuggestion?: HabitSuggestionDraft
    sessionHabitId: string | null
    relationshipFieldsLoaded: boolean
    relationshipFieldsTouchedRef: { current: EditRelationshipRefs['touched'] }
    tags: {
      selectedTagIds: readonly string[]
      resetTags: (ids?: string[]) => void
      replaceSelectedTags: (ids: string[]) => void
    }
    isFormDirty: boolean
    currentSlipAlertEnabled: boolean | undefined
    getHasItemType: () => boolean
    isOneTime: boolean
    originalEndDate: string
    reminderTimes: number[]
    selectedGoalIds: string[]
    initialGoalIds: string
    initialTagIds: string
    isSlipAlertDirty: () => boolean
    buildUpdateRequest: typeof BuildUpdateHabitRequest
    onHabitChanged: () => void
    resetModeDrafts: () => void
    resetForm: (values: HabitFormData) => void
    resetSlipAlertField: (defaultValue: boolean) => void
    applyMode: (mode: HabitFormMode) => void
    setOriginalEndDate: (date: string) => void
    setReminderTimes: (times: number[]) => void
    setSelectedGoalIds: (value: string[] | ((current: string[]) => string[])) => void
    setInitialTagIds: (json: string) => void
    setInitialGoalIds: (json: string) => void
    setInitialReminderTimes: (json: string) => void
    triggerValidation: () => Promise<boolean>
    openInvalidText: () => boolean
    validateAll: (context?: HabitFormValidationContext) => string | null
    getRawValues: () => unknown
    prepareParent: (isGeneral: boolean, baseline: HabitDetail['parentId']) => { change: Partial<UpdateHabitRequest>; error: string | null }
    onReminderEnabled?: () => void
    setSaveError: (message: string | null) => void
  }) {
    const hydratedRef = useRef(false)
    const baselineRef = useRef({ goalIds: [] as string[], tagIds: [] as string[] })
    const relationshipSessionHabitIdRef = useRef<string | null>(null)
    const previousLoadedRef = useRef(relationshipFieldsLoaded)
    const previousSessionRef = useRef<{ habitId: string | null; detailId: string | null }>({
      habitId: null,
      detailId: null,
    })
    const sessionDetailId = habitDetail?.id ?? null

    useLayoutEffect(() => {
      hydrateEditHabitRelationships({
        open,
        habit,
        habitDetail,
        sessionHabitId,
        relationshipFieldsLoaded,
        refs: {
          touched: relationshipFieldsTouchedRef.current,
          baseline: baselineRef.current,
          hydrated: hydratedRef,
          sessionHabitId: relationshipSessionHabitIdRef,
          previousLoaded: previousLoadedRef,
        },
        tags,
        setSelectedGoalIds: (updater) => setSelectedGoalIds(updater),
        setInitialTagIds,
        setInitialGoalIds,
        resetSlipAlertField,
      })
    }, [habit, habitDetail, initialSuggestion, open, relationshipFieldsLoaded, sessionHabitId, tags])

    useEffect(() => {
      syncEditHabitSessionPrefill({
        open,
        habit,
        habitDetail,
        initialSuggestion,
        sessionHabitId,
        sessionDetailId,
        relationshipFieldsLoaded,
        previousSessionRef,
        refs: {
          touched: relationshipFieldsTouchedRef.current,
          baseline: baselineRef.current,
          hydrated: hydratedRef,
        },
        isFormDirty,
        currentSlipAlertEnabled,
        onHabitChanged,
        resetModeDrafts,
        resetForm,
        applyMode,
        setOriginalEndDate,
        setReminderTimes,
        setSelectedGoalIds: (ids) => setSelectedGoalIds(ids),
        setInitialTagIds,
        setInitialGoalIds,
        setInitialReminderTimes,
        tags,
      })
    }, [habit, habitDetail, initialSuggestion, isFormDirty, open, relationshipFieldsLoaded, sessionDetailId, sessionHabitId, tags])

    return function prepareSave(parentBaseline: HabitDetail['parentId']) {
      return buildValidatedEditHabitRequest({
        parentBaseline,
        getHasItemType,
        triggerValidation,
        openInvalidText,
        validateAll,
        getRawValues,
        isOneTime,
        originalEndDate,
        reminderTimes,
        selectedGoalIds,
        selectedTagIds: tags.selectedTagIds,
        initialGoalIds,
        initialTagIds,
        isSlipAlertDirty,
        relationshipFieldsHydrated: hydratedRef.current,
        buildUpdateRequest,
        prepareParent,
        onReminderEnabled,
        setSaveError,
      })
    }
  }
}

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { BackHandler } from "react-native";
import { getTodayBoundary, selectionHasMore } from "@orbit/shared/utils";
import type { NormalizedHabit } from "@orbit/shared/types/habit";
import type { HabitListHandle } from "@/components/habit-list";
import { useUIStore } from "@/stores/ui-store";
import { useBulkActions } from "@/hooks/use-bulk-actions";
import { useProfile } from "@/hooks/use-profile";
import { shouldResetSelectionForViewChange } from "@/lib/habit-selection-state";

interface TodaySelectionInput {
  selectedDateStr: string;
  today: string;
  habitListRef: RefObject<HabitListHandle | null>;
  habitListAllLoadedIds: Set<string> | null;
  habitsById: Map<string, NormalizedHabit>;
  closeControlsMenu: () => void;
}

const NO_LOADED_HABIT_IDS = new Set<string>();

/**
 * Owns the Today screen's multi-select / bulk-action concern: the bulk
 * mutations, the select-all/deselect handlers, the hardware-back and
 * view-change selection resets, and the derived selection counts. Extracted
 * from TodayScreen unchanged.
 */
export function useTodaySelection({
  selectedDateStr,
  today,
  habitListRef,
  habitListAllLoadedIds,
  habitsById,
  closeControlsMenu,
}: TodaySelectionInput) {
  const { profile } = useProfile();
  const frequencyUnit = useUIStore((s) => s.activeFilters.frequencyUnit);
  const activeView = useUIStore((s) => s.activeView);
  const isSelectMode = useUIStore((s) => s.isSelectMode);
  const selectedHabitIds = useUIStore((s) => s.selectedHabitIds);
  const toggleSelectMode = useUIStore((s) => s.toggleSelectMode);
  const selectAllHabits = useUIStore((s) => s.selectAllHabits);
  const clearSelection = useUIStore((s) => s.clearSelection);
  const deselectAllHabits = useUIStore((s) => s.deselectAllHabits);

  const completionReadOnly = getTodayBoundary(selectedDateStr, today) === "read-only";
  const previousScopeRef = useRef({ selectedDateStr, frequencyUnit, activeView });

  const settleSelection = useCallback(() => {
    const listed = habitListRef.current?.allLoadedIds ?? habitsById.keys();
    if (selectionHasMore(listed, useUIStore.getState().selectedHabitIds)) deselectAllHabits();
    else clearSelection();
  }, [clearSelection, deselectAllHabits, habitListRef, habitsById]);

  const bulkActions = useBulkActions({
    selectedHabitIds,
    selectedDateStr,
    completionReadOnly,
    accountTimeZone: profile?.timeZone,
    habitsById,
    habitListRef,
    onSuccess: settleSelection,
    onPartialFailure: selectAllHabits,
  });
  const { setShowBulkDeleteConfirm, confirmBulkLog, skippableCount } =
    bulkActions;
  const [showBulkSkipSheet, setShowBulkSkipSheet] = useState(false);

  const allLoadedIds = habitListAllLoadedIds ?? NO_LOADED_HABIT_IDS;

  const allSelected =
    allLoadedIds.size > 0 &&
    Array.from(allLoadedIds).every((id) => selectedHabitIds.has(id));

  const selectedCount = selectedHabitIds.size;

  useEffect(() => {
    const scopeChanged = previousScopeRef.current.selectedDateStr !== selectedDateStr ||
      previousScopeRef.current.frequencyUnit !== frequencyUnit ||
      shouldResetSelectionForViewChange(previousScopeRef.current.activeView, activeView);
    previousScopeRef.current = { selectedDateStr, frequencyUnit, activeView };
    if (!scopeChanged) return;
    closeControlsMenu();
    setShowBulkDeleteConfirm(false);
    setShowBulkSkipSheet(false);
    clearSelection();
  }, [
    activeView,
    clearSelection,
    closeControlsMenu,
    frequencyUnit,
    selectedDateStr,
    setShowBulkDeleteConfirm,
  ]);

  useEffect(() => {
    if (!isSelectMode) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        clearSelection();
        return true;
      },
    );
    return () => subscription.remove();
  }, [clearSelection, isSelectMode]);

  const handleToggleSelectMode = useCallback(() => {
    if (isSelectMode) {
      clearSelection();
    } else {
      toggleSelectMode();
    }
    closeControlsMenu();
  }, [clearSelection, closeControlsMenu, isSelectMode, toggleSelectMode]);

  const handleSelectAll = useCallback(() => {
    selectAllHabits(Array.from(allLoadedIds));
  }, [allLoadedIds, selectAllHabits]);

  const handleDeselectAll = useCallback(() => {
    deselectAllHabits();
  }, [deselectAllHabits]);

  const handleOpenBulkDelete = useCallback(() => {
    if (selectedHabitIds.size === 0) return;
    setShowBulkDeleteConfirm(true);
  }, [selectedHabitIds, setShowBulkDeleteConfirm]);

  const handleOpenBulkLog = useCallback(() => {
    if (selectedHabitIds.size === 0) return;
    void confirmBulkLog();
  }, [confirmBulkLog, selectedHabitIds]);

  const handleOpenBulkSkip = useCallback(() => {
    if (selectedHabitIds.size === 0 || skippableCount === 0) return;
    setShowBulkSkipSheet(true);
  }, [selectedHabitIds, skippableCount]);

  return {
    completionReadOnly,
    showBulkSkipSheet,
    setShowBulkSkipSheet,
    ...bulkActions,
    clearSelection,
    allSelected,
    selectedCount,
    handleToggleSelectMode,
    handleSelectAll,
    handleDeselectAll,
    handleOpenBulkDelete,
    handleOpenBulkLog,
    handleOpenBulkSkip,
  };
}

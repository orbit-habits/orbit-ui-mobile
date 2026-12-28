import { canMoveTurnFrom, type HabitFlowStepKey } from '@orbit/shared/utils'
import { useTranslation } from "react-i18next";
import type { NormalizedHabit } from "@orbit/shared/types/habit";
import { plural } from '@orbit/shared/utils/plural';
import { EditHabitModal } from "@/components/habits/edit-habit-modal";
import { SkipToDaySheet } from "@/components/habits/skip-to-day-sheet";

import { ReferralDrawer } from "@/components/referral/referral-drawer";
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { useConfig } from '@/hooks/use-config'

interface TodayModalsProps {
  editHabit: NormalizedHabit | null;
  editHabitParentIsGeneral: boolean | null;
  onCloseEdit: () => void;
  editHabitOnSaved: (() => void | Promise<void>) | null;
  editHabitStartStep?: HabitFlowStepKey | null;
  showBulkDeleteConfirm: boolean;
  onBulkDeleteOpenChange: (open: boolean) => void;
  onConfirmBulkDelete: () => void;
  showBulkSkipSheet?: boolean;
  bulkSkipToday?: string;
  bulkSkipOpenDay?: string;
  onBulkSkipOpenChange?: (open: boolean) => void;
  onConfirmBulkSkip?: (toDate?: string) => void;
  selectedCount: number;
  showReferral: boolean;
  onCloseReferral: () => void;
}

/**
 * Renders the Today screen's overlay layer: the edit habit surface,
 * the bulk-action confirm dialog and the referral drawer. The root
 * layout owns the create navigation, so a press works before Today mounts.
 */
// react-doctor-disable-next-line no-many-boolean-props -- Deliberate presentational modal aggregator: each boolean is an independent modal/confirm visibility flag owned by TodayScreen; an options-object rewrite would churn the caller and the web parity mirror for no runtime benefit. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
export function TodayModals({
  editHabit,
  editHabitParentIsGeneral,
  onCloseEdit,
  editHabitOnSaved,
  editHabitStartStep,
  showBulkDeleteConfirm,
  onBulkDeleteOpenChange,
  onConfirmBulkDelete,
  showBulkSkipSheet = false,
  bulkSkipToday,
  bulkSkipOpenDay,
  onBulkSkipOpenChange,
  onConfirmBulkSkip,
  selectedCount,
  showReferral,
  onCloseReferral,
}: Readonly<TodayModalsProps>) {
  const { t } = useTranslation();
  return (
    <>
      <EditHabitModal
        open={!!editHabit}
        onClose={onCloseEdit}
        habit={editHabit}
        startStep={editHabitStartStep ?? undefined}
        onSaved={editHabitOnSaved ?? undefined}
        parentIsGeneral={editHabitParentIsGeneral}
      />

      <ConfirmSheet
        open={showBulkDeleteConfirm}
        title={t("habits.bulkDeleteTitle")}
        message={plural(t("habits.bulkDeleteMessage", { count: selectedCount }), selectedCount)}
        confirmLabel={t("habits.bulkDeleteConfirm")}
        destructive
        onCancel={() => onBulkDeleteOpenChange(false)}
        onConfirm={() => {
          onBulkDeleteOpenChange(false)
          onConfirmBulkDelete()
        }}
      />

      {showBulkSkipSheet ? (
        <BulkSkipSheet
          today={bulkSkipToday}
          openDay={bulkSkipOpenDay}
          onClose={() => onBulkSkipOpenChange?.(false)}
          onSkipNextOccurrence={() => onConfirmBulkSkip?.()}
          onSkipToDate={(toDate) => onConfirmBulkSkip?.(toDate)}
        />
      ) : null}

      <ReferralDrawer open={showReferral} onClose={onCloseReferral} />
    </>
  );
}

function BulkSkipSheet({ today, openDay, ...ways }: Readonly<{ today?: string; openDay?: string; onClose: () => void; onSkipNextOccurrence: () => void; onSkipToDate: (toDate: string) => void }>) {
  const { config } = useConfig()
  const picksDay = !today || !openDay || canMoveTurnFrom(openDay, today, config.moveKeepsOtherDays)
  return <SkipToDaySheet open today={today} picksDay={picksDay} {...ways} />
}

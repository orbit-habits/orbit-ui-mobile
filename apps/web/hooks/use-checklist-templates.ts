'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addChecklistTemplateHandlers, checklistTemplateKeys, QUERY_STALE_TIMES, removeChecklistTemplateHandlers } from '@orbit/shared/query'
import type { CreateChecklistTemplateContext } from '@orbit/shared/query'
import type {
  ChecklistTemplate,
  CreateChecklistTemplateRequest,
  CreateChecklistTemplateResponse,
} from '@orbit/shared/types/checklist-template'
import {
  createChecklistTemplateAction,
  deleteChecklistTemplateAction,
  listChecklistTemplatesAction,
} from '@/lib/actions/checklist-templates'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'

export function useChecklistTemplates() {
  return useQuery({
    queryKey: checklistTemplateKeys.lists(),
    queryFn: listChecklistTemplatesAction,
    staleTime: QUERY_STALE_TIMES.checklistTemplates,
  })
}

export function useCreateChecklistTemplate(onFailed?: () => void) {
  const queryClient = useQueryClient()

  return useAccountScopedMutation<
    CreateChecklistTemplateResponse,
    Error,
    CreateChecklistTemplateRequest,
    CreateChecklistTemplateContext
  >({
    mutationFn: (data, intendedAccountId) => createChecklistTemplateAction(data, intendedAccountId),

    ...addChecklistTemplateHandlers(queryClient, onFailed),
  })
}

export function useDeleteChecklistTemplate(onDeleted?: (template: ChecklistTemplate) => void) {
  const queryClient = useQueryClient()

  return useAccountScopedMutation<
    void,
    Error,
    string,
    { previous: ChecklistTemplate[] | undefined }
  >({
    mutationFn: (id, intendedAccountId) => deleteChecklistTemplateAction(id, intendedAccountId),

    ...removeChecklistTemplateHandlers(queryClient, onDeleted),
  })
}

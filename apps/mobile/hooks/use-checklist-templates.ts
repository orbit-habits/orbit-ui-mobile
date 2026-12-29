import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addChecklistTemplateHandlers, checklistTemplateKeys, QUERY_STALE_TIMES, removeChecklistTemplateHandlers } from '@orbit/shared/query'
import type { CreateChecklistTemplateContext } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type {
  ChecklistTemplate,
  CreateChecklistTemplateRequest,
  CreateChecklistTemplateResponse,
} from '@orbit/shared/types/checklist-template'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { apiClient } from '@/lib/api-client'

export function useChecklistTemplates() {
  return useQuery({
    queryKey: checklistTemplateKeys.lists(),
    queryFn: () => apiClient<ChecklistTemplate[]>(API.checklistTemplates.list),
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
    mutationFn: (data) =>
      apiClient<CreateChecklistTemplateResponse>(API.checklistTemplates.create, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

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
    mutationFn: async (id) => {
      await apiClient(API.checklistTemplates.delete(id), { method: 'DELETE' })
    },

    ...removeChecklistTemplateHandlers(queryClient, onDeleted),
  })
}

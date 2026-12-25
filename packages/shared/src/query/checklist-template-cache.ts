import type { QueryClient } from '@tanstack/query-core'
import type { ChecklistTemplate, CreateChecklistTemplateRequest } from '../types/checklist-template'
import { createClientId } from '../utils/client-id'
import { checklistTemplateKeys } from './keys'

type Templates = ChecklistTemplate[] | undefined
export interface ChecklistTemplatesContext { previous: Templates }

export interface ChecklistTemplateHandlers<Variables> {
  onMutate: (variables: Variables) => Promise<ChecklistTemplatesContext>
  onError: (error: unknown, variables: Variables, context: ChecklistTemplatesContext | undefined) => void
  onSettled: () => void
}

function templateHandlers<Variables>(queryClient: QueryClient, update: (templates: Templates, variables: Variables) => Templates): ChecklistTemplateHandlers<Variables> {
  const queryKey = checklistTemplateKeys.lists()
  return {
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<ChecklistTemplate[]>(queryKey)
      queryClient.setQueryData<ChecklistTemplate[]>(queryKey, (templates) => update(templates, variables))
      return { previous }
    },
    onError: (_error, _variables, context) => {
      queryClient.setQueryData(queryKey, context?.previous)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  }
}

export function addChecklistTemplateHandlers(queryClient: QueryClient): ChecklistTemplateHandlers<CreateChecklistTemplateRequest> {
  return templateHandlers<CreateChecklistTemplateRequest>(queryClient, (templates, { name, items }) => [...(templates ?? []), { id: createClientId('optimistic'), name, items }])
}

export function removeChecklistTemplateHandlers(queryClient: QueryClient): ChecklistTemplateHandlers<string> {
  return templateHandlers<string>(queryClient, (templates, id) => templates?.filter((template) => template.id !== id))
}

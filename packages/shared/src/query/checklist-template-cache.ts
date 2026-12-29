import type { QueryClient } from '@tanstack/query-core'
import type { ChecklistTemplate, CreateChecklistTemplateRequest, CreateChecklistTemplateResponse } from '../types/checklist-template'
import { createClientId } from '../utils/client-id'
import { checklistTemplateKeys } from './keys'

type Templates = ChecklistTemplate[] | undefined
export interface ChecklistTemplatesContext { previous: Templates }
export interface CreateChecklistTemplateContext extends ChecklistTemplatesContext { localId: string }

const LOCAL_TEMPLATE_PREFIX = 'optimistic'

export function isLocalChecklistTemplate(id: string): boolean {
  return id.startsWith(`${LOCAL_TEMPLATE_PREFIX}-`)
}

export interface ChecklistTemplateHandlers<Variables, Context = ChecklistTemplatesContext> {
  onMutate: (variables: Variables) => Promise<Context>
  onError: (error: unknown, variables: Variables, context: Context | undefined) => void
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

export function addChecklistTemplateHandlers(
  queryClient: QueryClient,
  onFailed?: () => void,
): ChecklistTemplateHandlers<CreateChecklistTemplateRequest, CreateChecklistTemplateContext> & {
  onSuccess: (data: CreateChecklistTemplateResponse, variables: CreateChecklistTemplateRequest, context: CreateChecklistTemplateContext | undefined) => void
} {
  const queryKey = checklistTemplateKeys.lists()
  const handlers = templateHandlers<CreateChecklistTemplateRequest & { id: string }>(
    queryClient, (templates, template) => [...(templates ?? []), template],
  )
  return {
    onMutate: async (data) => {
      const localId = createClientId(LOCAL_TEMPLATE_PREFIX)
      return { ...await handlers.onMutate({ ...data, id: localId }), localId }
    },
    onSuccess: ({ id }, _data, context) => {
      if (!context) return
      queryClient.setQueryData<ChecklistTemplate[]>(queryKey, (templates) => {
        if (templates?.some((template) => template.id === id)) {
          return templates.filter((template) => template.id !== context.localId)
        }
        return templates?.map((template) => template.id === context.localId ? { ...template, id } : template)
      })
    },
    onError: (error, data, context) => {
      if (context) handlers.onError(error, { ...data, id: context.localId }, context)
      onFailed?.()
    },
    onSettled: handlers.onSettled,
  }
}

export function removeChecklistTemplateHandlers(
  queryClient: QueryClient,
  onDeleted?: (template: ChecklistTemplate) => void,
): ChecklistTemplateHandlers<string> & {
  onSuccess: (data: void, id: string, context: ChecklistTemplatesContext | undefined) => void
} {
  return {
    ...templateHandlers<string>(queryClient, (templates, id) => templates?.filter((template) => template.id !== id)),
    onSuccess: (_data, id, context) => {
      const deleted = context?.previous?.find((template) => template.id === id)
      if (deleted) onDeleted?.(deleted)
    },
  }
}

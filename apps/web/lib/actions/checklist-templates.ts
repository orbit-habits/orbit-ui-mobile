'use client'

import type { CreateChecklistTemplateRequest, CreateChecklistTemplateResponse } from '@orbit/shared/types/checklist-template'
import { API } from '@orbit/shared/api'
import * as serverActions from '@/app/actions/checklist-templates'
import { bindServerAction } from '@/lib/client-action'
import { apiMutate } from '@/lib/api-mutate'

const TEMPLATE_ID_PATTERN = /^[\w-]{1,128}$/

export const listChecklistTemplatesAction = bindServerAction(serverActions.listChecklistTemplatesAction)

export const createChecklistTemplateAction = async (data: CreateChecklistTemplateRequest, intendedAccountId: string | null) =>
  apiMutate<CreateChecklistTemplateResponse>(API.checklistTemplates.create, { method: 'POST', body: data }, intendedAccountId)

export async function deleteChecklistTemplateAction(id: string, intendedAccountId: string | null): Promise<void> {
  if (!TEMPLATE_ID_PATTERN.test(id)) throw new Error('Invalid template id')
  await apiMutate(API.checklistTemplates.delete(id), { method: 'DELETE' }, intendedAccountId)
}

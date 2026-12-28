'use server'

import type { ChecklistTemplate } from '@orbit/shared/types/checklist-template'
import { API } from '@orbit/shared/api'
import { serverAuthFetch } from '@/lib/server-fetch'
import { wrapServerAction, type ServerActionResult } from './action-result'

export async function listChecklistTemplatesAction(): Promise<ServerActionResult<ChecklistTemplate[]>> {
  return wrapServerAction(() => serverAuthFetch(API.checklistTemplates.list))
}

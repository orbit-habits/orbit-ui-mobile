import { QueryClient } from '@tanstack/query-core'
import { expect, it } from 'vitest'
import { addChecklistTemplateHandlers, isLocalChecklistTemplate } from '../query/checklist-template-cache'
import { checklistTemplateKeys } from '../query/keys'
import type { ChecklistTemplate } from '../types/checklist-template'

it('replaces each local template with its saved ID when creates finish in a different order', async () => {
  const client = new QueryClient()
  const handlers = addChecklistTemplateHandlers(client)
  const list = () => client.getQueryData<ChecklistTemplate[]>(checklistTemplateKeys.lists())
  const template = { name: 'Before the hike', items: ['Fill bottle', 'Pack snacks', 'Find keys', 'Check weather'] }

  const first = await handlers.onMutate(template)
  const second = await handlers.onMutate(template)
  expect(first.localId).not.toBe(second.localId)
  expect(isLocalChecklistTemplate(first.localId)).toBe(true)

  handlers.onSuccess({ id: 'second' }, template, second)
  expect(list()).toEqual([{ ...template, id: first.localId }, { ...template, id: 'second' }])

  handlers.onSuccess({ id: 'first' }, template, first)
  expect(list()).toEqual([{ ...template, id: 'first' }, { ...template, id: 'second' }])
})

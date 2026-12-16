import { evalSnapshot } from './fixtures/eval-snapshot.mjs'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { afterEach, expect, it, vi } from 'vitest'
import { beforeEach } from '../hooks.mjs'
import { sentTurn, streamedTurn } from './fixtures/offer-stream.mjs'
import { offlineCredentials, refreshResponse } from './fixtures/credentials.mjs'
import { chatResponse, preview, toolCall } from './fixtures/producer.mjs'
import AstraHttpProvider from '../http-provider.mjs'
import { summarize, writeResults } from '../report.mjs'
import { recordedStream } from './fixtures/core-replay.mjs'
const directories = []
afterEach(() => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

it.each(['valid', 'no-reminder', 'malformed-removal'])(
  'B prepares any removable reminder group for rejection and retains failed setup evidence: %s', async (fault) => {
    offlineCredentials()
    const corpus = parse(readFileSync(new URL('../composition-scenarios.yaml', import.meta.url), 'utf8'), { merge: true })
    const source = structuredClone(corpus.find((entry) => entry.metadata.id === 'offers-preview-rejection-en'))
    let requestId
    let chats = 0
    vi.stubGlobal('fetch', async (url, options) => {
      const path = new URL(url).pathname
      if (path === '/health') return Response.json({ status: 'Healthy', commit: null, checks: [] })
      if (path === '/api/auth/refresh') return refreshResponse()
      if (path === '/api/eval/snapshot') return Response.json(evalSnapshot({ habits: [], goals: [], tags: [], checklistTemplates: [] }))
      expect(path).toBe('/api/chat/stream')
      chats++
      const sent = await sentTurn(url, options)
      requestId = sent.requestId
      const pending = preview('Drink water person@example.invalid offline-refresh')
      const base = pending.items[0].fields[0]
      pending.items[0].fields = [{ ...base, field: 'title', newValue: 'Drink water', proposedValue: 'Drink water', provenance: 'requested' }]
      if (fault !== 'no-reminder') pending.items[0].fields.push({ ...base, field: 'scheduled_reminders',
        proposedValue: [{ when: 'same_day', time: '09:00' }], provenance: 'suggested',
        removal: { offerKey: 'preview:scheduled_reminders', field: 'scheduled_reminders',
          fields: fault === 'malformed-removal' ? ['title'] : ['scheduled_reminders'] } })
      return streamedTurn({ ...chatResponse(requestId, [toolCall('create_habit', { title: 'Drink water' }, 'PendingConfirmation', 'setup-write', sent.clientContext)]),
        aiMessage: null, parts: [], pendingOperations: [pending] }, requestId)
    })
    const prepared = (await beforeEach({ test: source })).test
    if (fault === 'valid') {
      expect(prepared.vars.preconditionFailure).toBeUndefined()
      expect(prepared.vars.baselinePreview[0].items[0].fields[1].field).toBe('scheduled_reminders')
    } else {
      expect(prepared.vars.preconditionFailure).toBeTruthy()
      const response = await new AstraHttpProvider({ config: {} }).callApi(prepared.vars.input, { vars: prepared.vars })
      expect(response.metadata.astraPreconditionFailure).toBe(true)
      const directory = mkdtempSync(join(tmpdir(), 'astra-setup-evidence-'))
      directories.push(directory)
      writeResults([{ testCase: prepared, response, success: false }], directory)
      const contents = readFileSync(join(directory, 'attempts/offers-preview-rejection-en-r1.json'), 'utf8')
      const evidence = JSON.parse(contents)
      expect(evidence.setup.requestId).toBe(requestId)
      expect(evidence.setup.answer).toContain('Drink water')
      expect(evidence.setup.toolCalls[0]).toMatchObject({ name: 'create_habit', resultStatus: 'PendingConfirmation',
        result: { success: true, payload: { status: 'awaiting_confirmation' } } })
      expect(contents).not.toMatch(/person@example.invalid|offline-refresh/)
    }
    expect(chats).toBe(1)
  },
)

vi.mock('../fixtures/reset.mjs', async (importOriginal) => ({ ...await importOriginal(), resetFixture: vi.fn() }))

it('reports a setup turn without a starting step as unavailable and sends no save request', async () => {
  offlineCredentials()
  vi.stubEnv('ORBIT_EVAL_HABIT_ID', 'water')
  vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://orbit-api-staging-uqu2.onrender.com')
  const corpus = parse(readFileSync(new URL('../composition-scenarios.yaml', import.meta.url), 'utf8'))
  const test = structuredClone(corpus.find((entry) => entry.metadata.id === 'composition-one-small-step-save-checklist-en'))
  const requests = []
  const answer = recordedStream([[{ type: 'started', turnId: 'turn', state: 'running', replayed: false },
    { type: 'final', turnId: 'turn', state: 'completed', response: { ...chatResponse('request'), conversationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' } }]], requests)
  vi.stubGlobal('fetch', async (url, options) => {
    const path = new URL(url).pathname
    if (path === '/health') return Response.json({ status: 'Healthy', commit: null, checks: [] })
    if (path === '/api/auth/refresh') return refreshResponse()
    if (path === '/api/eval/snapshot') return Response.json(evalSnapshot({ habits: [{ id: 'water', title: 'Water', checklistItems: [{ text: 'Fill bottle', isChecked: false }] }] }))
    expect(path).toBe('/api/chat/stream')
    return answer(url, options)
  })
  const prepared = (await beforeEach({ test })).test
  expect(prepared.vars.preconditionFailure).toContain('Correction setup failed: Missing one starting-step block with server actions and no prose.')
  const response = await new AstraHttpProvider({ config: {} }).callApi('Save the step.', { vars: prepared.vars })
  expect(requests.map((request) => request.form.get('message'))).toEqual([test.vars.setup.input])
  expect(response.metadata.astraPreconditionFailure).toBe(true)
  const summary = summarize([{ testCase: prepared, response, success: false }], [prepared.metadata])
  expect(summary.cases[0]).toMatchObject({ unavailable: 1, allAttemptsPass: 'incomplete' })
})

import { describe, expect, it } from 'vitest'
import {
  createPreAccountSession,
  toPreAccountStepEvent,
  type GuidedFlowEvent,
  type PreAccountEvent,
  type PreAccountTransport,
} from '../utils/guided-flow-events'

interface Sent { name: string; properties: unknown; instant: boolean; transport: number }

function harness(options: { optedOut?: boolean; connectGate?: Promise<void> } = {}) {
  const sent: Sent[] = []
  const stopped: number[] = []
  let connects = 0
  const session = createPreAccountSession({
    isOptedOut: () => options.optedOut ?? false,
    connect: async () => {
      connects += 1
      const id = connects
      await options.connectGate
      const transport: PreAccountTransport = {
        capture: (event: PreAccountEvent, captureOptions) => { sent.push({ name: event.name, properties: event.properties, instant: captureOptions?.instant === true, transport: id }) },
        stop: () => { stopped.push(id) },
      }
      return transport
    },
  })
  return { session, sent, stopped, connects: () => connects }
}

const step = (flow: GuidedFlowEvent['properties']['flow'], name: string): GuidedFlowEvent => ({ name: 'guided_flow_step_viewed', properties: { flow, step: name, step_count: 5 } })
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('count before the account', () => {
  it('sends the opening and the first two steps under one transport', async () => {
    const { session, sent } = harness()
    session.open()
    await settle()
    session.step(step('onboarding', 'intro'))
    session.step(step('onboarding', 'what'))
    expect(sent.map((item) => item.name)).toEqual(['pre_account_opened', 'pre_account_step_viewed', 'pre_account_step_viewed'])
    expect(new Set(sent.map((item) => item.transport)).size).toBe(1)
    expect(sent[1]?.properties).toEqual({ flow: 'onboarding', step: 'intro' })
  })

  it('keeps events that come before the client is ready, in order', async () => {
    let release!: () => void
    const { session, sent } = harness({ connectGate: new Promise<void>((resolve) => { release = resolve }) })
    session.open()
    session.step(step('onboarding', 'intro'))
    session.step(step('sign_in', 'email'))
    await settle()
    expect(sent).toEqual([])
    release()
    await settle()
    expect(sent.map((item) => item.name)).toEqual(['pre_account_opened', 'pre_account_step_viewed', 'pre_account_step_viewed'])
    expect(sent.map((item) => (item.properties as { step?: string }).step)).toEqual([undefined, 'intro', 'email'])
  })

  it('sends the finish at once with the method, stops the client and ignores later steps', async () => {
    const { session, sent, stopped } = harness()
    session.open()
    await settle()
    session.finish('google')
    session.step(step('onboarding', 'what'))
    expect(sent.at(-1)).toMatchObject({ name: 'pre_account_finished', properties: { method: 'google' }, instant: true })
    expect(sent.filter((item) => item.name === 'pre_account_step_viewed')).toEqual([])
    expect(stopped).toEqual([1])
  })

  it('sends a finish that comes before the client is ready, then stops', async () => {
    let release!: () => void
    const { session, sent, stopped } = harness({ connectGate: new Promise<void>((resolve) => { release = resolve }) })
    session.open({ announce: false })
    session.finish('magic_code')
    session.close()
    release()
    await settle()
    expect(sent.map((item) => item.name)).toEqual(['pre_account_finished'])
    expect(stopped).toEqual([1])
  })

  it('sends nothing and makes no client when analytics are off on the device', async () => {
    const { session, sent, connects } = harness({ optedOut: true })
    session.open()
    session.step(step('onboarding', 'intro'))
    session.finish('apple')
    await settle()
    expect(sent).toEqual([])
    expect(connects()).toBe(0)
  })

  it('gives a new transport at each opening', async () => {
    const { session, sent, stopped } = harness()
    session.open()
    await settle()
    session.close()
    session.open()
    await settle()
    expect(stopped).toEqual([1])
    expect(sent.map((item) => item.transport)).toEqual([1, 2])
  })

  it('stops a client that finishes starting after the count closed', async () => {
    let release!: () => void
    const { session, sent, stopped } = harness({ connectGate: new Promise<void>((resolve) => { release = resolve }) })
    session.open()
    await settle()
    session.close()
    release()
    await settle()
    expect(sent).toEqual([])
    expect(stopped).toEqual([1])
  })
})

describe('step events before the account', () => {
  it('reads only the steps of the onboarding and sign-in flows', () => {
    expect(toPreAccountStepEvent(step('onboarding', 'what'))).toEqual({ name: 'pre_account_step_viewed', properties: { flow: 'onboarding', step: 'what' } })
    expect(toPreAccountStepEvent(step('sign_in', 'code'))).toEqual({ name: 'pre_account_step_viewed', properties: { flow: 'sign_in', step: 'code' } })
    expect(toPreAccountStepEvent(step('habit_create', 'what'))).toBeNull()
    expect(toPreAccountStepEvent({ name: 'guided_flow_abandoned', properties: { flow: 'onboarding', step: 'what' } })).toBeNull()
    expect(toPreAccountStepEvent({ name: 'guided_flow_completed', properties: { flow: 'onboarding', step_count: 4, used_ai_read: true } })).toBeNull()
  })
})

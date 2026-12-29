import React from 'react'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { API } from '@orbit/shared/api'
import { VOICE_SILENCE_TIMEOUT_MS, VOICE_LEVEL_POLL_MS } from '@orbit/shared/chat'
import { subscribeComposerVoiceLevel, voiceLevelFromRms } from '@orbit/shared/hooks'

import { useSpeechToText } from '@/hooks/use-speech-to-text'
import { useThrottleStore } from '@/stores/throttle-store'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const TestRenderer = require('react-test-renderer')

type AnalysisHandler = (event: { dataPoints: { rms: number }[] }) => Promise<void>

const mocks = vi.hoisted(() => ({
  apiClient: vi.fn(),
  requestPermissionsAsync: vi.fn(() => Promise.resolve({ granted: true })),
  startRecording: vi.fn(),
  stopRecording: vi.fn(() => Promise.resolve({ fileUri: 'file:///tmp/recording.wav' })),
  onAnalysis: undefined as AnalysisHandler | undefined,
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

vi.mock('@siteed/audio-studio', () => ({
  AudioStudioModule: {
    requestPermissionsAsync: mocks.requestPermissionsAsync,
  },
  useAudioRecorder: () => ({
    startRecording: mocks.startRecording,
    stopRecording: mocks.stopRecording,
  }),
}))

type SpeechApi = ReturnType<typeof useSpeechToText>

async function renderHook(): Promise<{ current: SpeechApi }> {
  const ref: { current: SpeechApi | null } = { current: null }

  function Harness() {
    ref.current = useSpeechToText()
    return null
  }

  await TestRenderer.act(async () => {
    TestRenderer.create(<Harness />)
    await Promise.resolve()
  })

  if (!ref.current) {
    throw new Error('useSpeechToText did not render')
  }

  return ref as { current: SpeechApi }
}

describe('useSpeechToText', () => {
  beforeEach(() => {
    useThrottleStore.getState().clear()
    mocks.apiClient.mockReset()
    mocks.requestPermissionsAsync.mockReset()
    mocks.requestPermissionsAsync.mockResolvedValue({ granted: true })
    mocks.startRecording.mockReset()
    mocks.startRecording.mockImplementation((config: { onAudioAnalysis?: AnalysisHandler }) => {
      mocks.onAnalysis = config.onAudioAnalysis
      return Promise.resolve({ fileUri: 'file:///tmp/recording.wav' })
    })
    mocks.stopRecording.mockReset()
    mocks.stopRecording.mockResolvedValue({ fileUri: 'file:///tmp/recording.wav' })
    mocks.onAnalysis = undefined
  })

  it('blocks microphone access during a timed throttle and permits recording at the deadline', async () => {
    const retryAt = Date.now() + 60_000
    useThrottleStore.getState().show(429, { retryAfterUtc: new Date(retryAt).toISOString() })
    const hook = await renderHook()
    await TestRenderer.act(async () => { await hook.current.startRecording() })
    expect(hook.current.isRecording).toBe(false)
    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled()
    vi.spyOn(Date, 'now').mockReturnValue(retryAt)
    await TestRenderer.act(async () => { await hook.current.startRecording() })
    expect(hook.current.isRecording).toBe(true)
    vi.restoreAllMocks()
    mocks.apiClient.mockResolvedValue({ text: 'log water' })
    await TestRenderer.act(async () => { await hook.current.stopRecording() })
  })

  it('starts one recording that the next press stops when the person presses twice before it starts', async () => {
    mocks.apiClient.mockResolvedValue({ text: 'log water' })
    mocks.startRecording.mockResolvedValueOnce({ fileUri: 'file:///tmp/recording.wav' }).mockRejectedValueOnce(new Error('ALREADY_RECORDING'))
    const hook = await renderHook()
    await TestRenderer.act(async () => { await Promise.all([hook.current.startRecording(), hook.current.startRecording()]) })
    expect(mocks.startRecording).toHaveBeenCalledOnce()
    expect(hook.current.error).toBeNull()
    expect(hook.current.isRecording).toBe(true)
    await TestRenderer.act(async () => { hook.current.toggleRecording(); await Promise.resolve() })
    expect(mocks.stopRecording).toHaveBeenCalledOnce()
  })

  it('asks again after a refusal of the microphone', async () => {
    mocks.requestPermissionsAsync.mockResolvedValueOnce({ granted: false })
    const hook = await renderHook()
    await TestRenderer.act(async () => { await hook.current.startRecording() })
    await TestRenderer.act(async () => { await hook.current.startRecording() })
    expect(hook.current.isRecording).toBe(true)
  })

  it('records, uploads the audio, and commits the transcribed text', async () => {
    mocks.apiClient.mockResolvedValue({ text: '  log water  ' })
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })
    expect(hook.current.isRecording).toBe(true)
    expect(mocks.startRecording).toHaveBeenCalledTimes(1)

    await TestRenderer.act(async () => {
      await hook.current.stopRecording()
      await Promise.resolve()
    })

    expect(mocks.apiClient).toHaveBeenCalledWith(
      API.chat.transcribe,
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
    )
    expect(hook.current.transcript).toBe('log water')
    expect(hook.current.isRecording).toBe(false)
    expect(hook.current.isTranscribing).toBe(false)
    expect(hook.current.error).toBeNull()
  })

  it('surfaces the no-speech message when the transcript is empty', async () => {
    mocks.apiClient.mockResolvedValue({ text: '   ' })
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })
    await TestRenderer.act(async () => {
      await hook.current.stopRecording()
      await Promise.resolve()
    })

    expect(hook.current.transcript).toBe('')
    expect(hook.current.error).toBe('speech.noSpeech')
  })

  it('surfaces a friendly error when the upload fails', async () => {
    mocks.apiClient.mockRejectedValue(new Error('network down'))
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })
    await TestRenderer.act(async () => {
      await hook.current.stopRecording()
      await Promise.resolve()
    })

    expect(hook.current.error).toBe('errors.api.transcriptionFailed')
    expect(hook.current.isTranscribing).toBe(false)
  })

  it('denies recording and surfaces the mic-denied message without recording', async () => {
    mocks.requestPermissionsAsync.mockResolvedValue({ granted: false })
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })

    expect(hook.current.isRecording).toBe(false)
    expect(hook.current.error).toBe('speech.micDeniedDevice')
    expect(mocks.startRecording).not.toHaveBeenCalled()
    expect(mocks.apiClient).not.toHaveBeenCalled()
    TestRenderer.act(() => { hook.current.clearError() })
    expect(hook.current.error).toBeNull()
  })

  it('auto-stops and transcribes after a silence once speech has been detected', async () => {
    mocks.apiClient.mockResolvedValue({ text: 'log water' })
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })
    expect(hook.current.isRecording).toBe(true)
    expect(mocks.onAnalysis).toBeTypeOf('function')

    await TestRenderer.act(async () => {
      await mocks.onAnalysis?.({ dataPoints: [{ rms: 0.5 }] })
      const silentPolls = Math.ceil(VOICE_SILENCE_TIMEOUT_MS / VOICE_LEVEL_POLL_MS)
      for (let i = 0; i < silentPolls; i++) {
        await mocks.onAnalysis?.({ dataPoints: [{ rms: 0.001 }] })
      }
      await Promise.resolve()
    })

    expect(mocks.stopRecording).toHaveBeenCalled()
    expect(hook.current.isRecording).toBe(false)
    expect(hook.current.transcript).toBe('log water')
  })

  it('publishes one voice level for each analysis callback that holds a sample', async () => {
    const levels: number[] = []
    const unsubscribe = subscribeComposerVoiceLevel((level) => levels.push(level))
    const hook = await renderHook()
    await TestRenderer.act(async () => { await hook.current.startRecording() })
    await TestRenderer.act(async () => {
      await mocks.onAnalysis?.({ dataPoints: [{ rms: 0.9 }, { rms: 0.05 }] })
      await mocks.onAnalysis?.({ dataPoints: [] })
      await mocks.onAnalysis?.({ dataPoints: [{ rms: 0.2 }] })
    })
    expect(levels).toEqual([voiceLevelFromRms(0.05), 1])
    unsubscribe()
    mocks.apiClient.mockResolvedValue({ text: 'log water' })
    await TestRenderer.act(async () => { await hook.current.stopRecording() })
  })

  it('surfaces the stop-failure message when stopping the recording throws', async () => {
    const hook = await renderHook()

    await TestRenderer.act(async () => {
      await hook.current.startRecording()
    })

    mocks.stopRecording.mockRejectedValueOnce(new Error('boom'))
    await TestRenderer.act(async () => {
      await hook.current.stopRecording()
      await Promise.resolve()
    })

    expect(hook.current.error).toBe('speech.failedToStop')
    expect(hook.current.isRecording).toBe(false)
  })
})

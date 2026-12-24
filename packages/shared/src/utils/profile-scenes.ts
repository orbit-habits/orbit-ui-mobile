import type { SceneSpec } from '../contracts/kit'

const sky = { target: 'sky' }

/** What Orbit does on each page under the profile. Web and phone share them. */
export const PROFILE_SCENES = {
  name: { act: 'hello', options: { ...sky, size: 1.2 } },
  exported: { act: 'done', options: sky },
  fresh: { act: 'beside', options: { ...sky, name: 'plant', thing: 1.6, tall: 1.12, size: 1 } },
  freshSure: { act: 'hello', options: { ...sky, size: 1.2 } },
  freshDone: { act: 'beside', options: { ...sky, name: 'plant', thing: 2, tall: 1.12, size: 1.25 } },
  bye: { act: 'nap', options: { ...sky, size: 1.5 } },
  code: { act: 'mail', options: { ...sky, way: 'in', size: 1.3 } },
  codeOver: { act: 'nap', options: { ...sky, size: 1.4 } },
  notify: { act: 'alarm', options: sky },
  notifyOff: { act: 'beside', options: { ...sky, name: 'clock', thing: 2, size: 1.25 } },
  orbit: { act: 'beside', options: { ...sky, name: 'book', thing: 1.6, size: 1.25 } },
  notion: { act: 'chain', options: { ...sky, state: 'join', size: 0.85 } },
  notionOff: { act: 'chain', options: { ...sky, state: 'cut' } },
  help: { act: 'hello', options: { ...sky, size: 1.2 } },
  helpSent: { act: 'mail', options: { ...sky, way: 'out' } },
  helpFail: { act: 'tumble', options: sky },
  keys: { act: 'guide', options: sky },
  keyNew: { act: 'hello', options: { ...sky, size: 1.2 } },
  keyMade: { act: 'done', options: sky },
  keyOff: { act: 'chain', options: { ...sky, state: 'cut' } },
  mcp: { act: 'device', options: { ...sky, size: 0.8 } },
  keysLock: { act: 'device', options: sky },
  widget: { act: 'device', options: { ...sky, what: 'slate', size: 0.8 } },
  page: { act: 'home' },
} as const satisfies Record<string, SceneSpec>

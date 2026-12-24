declare module 'react-test-renderer' {
  import type { ElementType, ReactElement } from 'react'

  export interface ReactTestRendererJSON {
    type: string
    props: Record<string, unknown>
    children: (ReactTestRendererJSON | string)[] | string | null
  }

  export interface ReactTestInstance {
    type: ElementType
    props: Record<string, unknown>
    parent: ReactTestInstance | null
    findAll(predicate: (node: ReactTestInstance) => boolean): ReactTestInstance[]
    findAllByType(type: unknown): ReactTestInstance[]
  }

  export interface ReactTestRenderer {
    root: ReactTestInstance
    update: (element: ReactElement) => void
    unmount: () => void
    // The tests read the host tree with the host shape of each measure helper, so the tree is typed by its reader.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    toJSON: () => any
  }

  export function create(element: ReactElement): ReactTestRenderer
  export function act(callback: () => void | Promise<void>): void | Promise<void>
}

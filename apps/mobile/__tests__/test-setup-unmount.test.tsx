import { useEffect } from 'react'
import TestRenderer, { act, create } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'

const required: typeof import('react-test-renderer') = require('react-test-renderer')
const cleanedUp: string[] = []

function Mounted({ form }: Readonly<{ form: string }>) {
  useEffect(() => () => { cleanedUp.push(form) }, [form])
  return null
}

describe('the mobile test setup', () => {
  it('mounts a tree in each import form and unmounts none', () => {
    void act(() => {
      required.create(<Mounted form="require" />)
      TestRenderer.create(<Mounted form="default import" />)
      create(<Mounted form="named import" />)
    })

    expect(cleanedUp).toEqual([])
  })

  it('has unmounted each tree of the earlier test', () => {
    expect(cleanedUp).toEqual(['require', 'default import', 'named import'])
  })
})

import { describe, it, expect } from 'vitest'
import { API } from '../api/endpoints'
import { uploadMutationKeys } from '../query'

describe('upload contract', () => {
  it('exposes the sign endpoint', () => {
    expect(API.uploads.sign).toBe('/api/uploads/sign')
  })

  it('builds the sign mutation key', () => {
    expect(uploadMutationKeys.sign()).toEqual(['uploads', 'sign'])
  })

})

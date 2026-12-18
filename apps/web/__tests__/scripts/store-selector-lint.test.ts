// @vitest-environment node
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

const packageRoot = new URL('../../', import.meta.url).pathname
const typedLintHostPath = new URL('../../components/ui/throttle-screen.tsx', import.meta.url).pathname

const selectorlessProbe = `import { useThrottleStore } from '@/stores/throttle-store'

export function Probe() {
  const { error } = useThrottleStore()
  return error
}
`

describe('web lint of store reads', () => {
  let eslint: ESLint
  beforeAll(async () => {
    eslint = new ESLint({
      cwd: packageRoot,
      ruleFilter: ({ ruleId }) => ruleId === 'local/store-selector-required',
      overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    })
    await eslint.lintText('', { filePath: typedLintHostPath })
  }, 60_000)

  it('rejects a store read with no selector at error severity', async () => {
    const [result] = await eslint.lintText(selectorlessProbe, { filePath: typedLintHostPath })
    if (!result) throw new Error('ESLint returned no result for the probe')

    expect(result.fatalErrorCount).toBe(0)
    expect(result.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'local/store-selector-required', severity: 2 }),
      ]),
    )
  }, 60_000)
})

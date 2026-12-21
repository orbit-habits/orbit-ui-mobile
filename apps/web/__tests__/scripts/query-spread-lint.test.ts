// @vitest-environment node
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

const packageRoot = new URL('../../', import.meta.url).pathname
const typedLintHostPath = new URL('../../components/ui/throttle-screen.tsx', import.meta.url).pathname

const querySpreadProbe = `import { useQuery } from '@tanstack/react-query'

export function useProbe() {
  const query = useQuery({ queryKey: ['probe'], queryFn: () => 1 })
  return { ...query }
}
`

describe('web lint of a spread query result', () => {
  let eslint: ESLint
  beforeAll(async () => {
    eslint = new ESLint({
      cwd: packageRoot,
      ruleFilter: ({ ruleId }) => ruleId === 'local/no-query-spread',
      overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    })
    await eslint.lintText('', { filePath: typedLintHostPath })
  }, 60_000)

  it('rejects a spread of a query result at error severity', async () => {
    const [result] = await eslint.lintText(querySpreadProbe, { filePath: typedLintHostPath })
    if (!result) throw new Error('ESLint returned no result for the probe')

    expect(result.fatalErrorCount).toBe(0)
    expect(result.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'local/no-query-spread', severity: 2 }),
      ]),
    )
  }, 60_000)
})

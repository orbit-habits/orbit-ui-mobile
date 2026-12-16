import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

const packageRoot = new URL('../../', import.meta.url).pathname
const typedLintHostPath = new URL('../../components/navigation/bottom-tab-bar.tsx', import.meta.url).pathname

const pressStateProbe = `import { useState } from 'react'
import { Pressable } from 'react-native'

export function Probe() {
  const [pressed, setPressed] = useState(false)
  return <Pressable accessibilityState={{ selected: pressed }} onPressIn={() => setPressed(true)} />
}
`

describe('mobile lint of press feedback', () => {
  let eslint: ESLint
  beforeAll(async () => {
    eslint = new ESLint({
      cwd: packageRoot,
      ruleFilter: ({ ruleId }) => ruleId === 'local/no-state-on-press',
      overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
    })
    await eslint.lintText('', { filePath: typedLintHostPath })
  }, 60_000)

  it('rejects React state set on press in at error severity', async () => {
    const [result] = await eslint.lintText(pressStateProbe, { filePath: typedLintHostPath })
    if (!result) throw new Error('ESLint returned no result for the probe')

    expect(result.fatalErrorCount).toBe(0)
    expect(result.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'local/no-state-on-press', severity: 2 }),
      ]),
    )
  }, 60_000)
})

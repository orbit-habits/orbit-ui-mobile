// Merges the lcov reports of the test groups into coverage/lcov.info for the SonarCloud scan, with every source path
// relative to the repository root. Run it from the repository root.
import fs from 'node:fs'
import path from 'node:path'

const reports = [
  { file: 'apps/web/coverage/lcov.info', prefix: 'apps/web' },
  { file: 'apps/mobile/coverage/lcov.info', prefix: 'apps/mobile' },
  { file: 'apps/desktop/coverage/lcov.info', prefix: 'apps/desktop' },
  { file: 'packages/shared/coverage/lcov.info', prefix: 'packages/shared' },
]

const outputPath = path.join('coverage', 'lcov.info')
fs.mkdirSync(path.dirname(outputPath), { recursive: true })

const merged = []

for (const report of reports) {
  if (!fs.existsSync(report.file)) continue

  const content = fs.readFileSync(report.file, 'utf8')
  const lines = content.split(/\r?\n/)

  for (const line of lines) {
    if (!line.startsWith('SF:')) {
      merged.push(line)
      continue
    }

    const sourceFile = line.slice(3).replace(/\\/g, '/')
    const normalized = path.posix.normalize(sourceFile.startsWith(report.prefix)
      ? sourceFile
      : `${report.prefix}/${sourceFile}`)

    merged.push(`SF:${normalized}`)
  }
}

fs.writeFileSync(outputPath, merged.join('\n'))

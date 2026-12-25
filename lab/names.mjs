// Names a place of a built script by its source file and line, through the source map of the build.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const { TraceMap, originalPositionFor } = createRequire(import.meta.url)('@jridgewell/trace-mapping')
const root = join(process.env.RUNNER_TEMP ?? '', `web-${process.env.VERSION}`, 'apps/web/.next/static')
const maps = new Map()
export function nameOf(frame) {
  const short = (frame.functionName || 'anon') + '@' + frame.url.split('/').pop().slice(0, 14) + ':' + frame.lineNumber
  const at = frame.url.indexOf('/_next/static/'); if (at < 0) return short
  const path = decodeURIComponent(frame.url.slice(at + 14).split('?')[0])
  if (!maps.has(path)) { const file = join(root, path + '.map'); maps.set(path, existsSync(file) ? new TraceMap(readFileSync(file, 'utf8')) : null) }
  const map = maps.get(path); if (!map) return short
  const p = originalPositionFor(map, { line: frame.lineNumber + 1, column: Math.max(0, frame.columnNumber) })
  return p.source ? (p.name ?? frame.functionName ?? 'anon') + '@' + p.source.split('/').slice(-2).join('/').split('?')[0] + ':' + p.line : short
}

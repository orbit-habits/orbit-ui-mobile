import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ConfigPlugin } from '@expo/config-plugins'
import { compileModsAsync } from '@expo/config-plugins'
import { SaxesParser } from 'saxes'

const require = createRequire(import.meta.url)
const withWidget = require('../../plugins/with-ios-widget') as ConfigPlugin
const plist = (require('@expo/plist') as typeof import('@expo/plist')).default

export interface GeneratedIosWidgetTarget {
  targetRoot: string
  postScriptFonts: string[]
  strings: Record<'en' | 'pt-BR', Record<string, string>>
  cleanup: () => void
}

function findNameTable(buffer: Buffer): number | null {
  for (let index = 0; index < buffer.readUInt16BE(4); index++) {
    const record = 12 + index * 16
    if (buffer.toString('ascii', record, record + 4) === 'name') return buffer.readUInt32BE(record + 8)
  }
  return null
}

function readPostScriptRecord(buffer: Buffer, storage: number, entry: number): string | null {
  const platformId = buffer.readUInt16BE(entry)
  if (buffer.readUInt16BE(entry + 6) !== 6) return null
  const offset = storage + buffer.readUInt16BE(entry + 10)
  const slice = buffer.subarray(offset, offset + buffer.readUInt16BE(entry + 8))
  if (platformId === 1) return slice.toString('ascii')
  return platformId === 3 ? new TextDecoder('utf-16be').decode(slice) : null
}

function postScriptFontName(buffer: Buffer): string {
  const table = findNameTable(buffer)
  if (table === null) throw new Error('Missing TrueType name table')
  const storage = table + buffer.readUInt16BE(table + 4)
  for (let index = 0; index < buffer.readUInt16BE(table + 2); index++) {
    const decoded = readPostScriptRecord(buffer, storage, table + 6 + index * 12)
    if (decoded) return decoded
  }
  throw new Error('Missing TrueType PostScript name')
}

const parseStrings = (text: string) =>
  Object.fromEntries([...text.matchAll(/^"([^"]+)"\s*=\s*"([^"]*)";$/gm)].map((m) => [m[1]!, m[2]!]))

export async function generateIosWidgetTarget(): Promise<GeneratedIosWidgetTarget> {
  const directory = mkdtempSync(join(tmpdir(), 'orbit-ios-widget-'))
  execFileSync('/usr/bin/tar', ['-xzf', require.resolve('expo/template.tgz'), '-C', directory, 'package/ios'])
  const projectRoot = join(directory, 'package')
  const configured = withWidget({
    name: 'HelloWorld', slug: 'orbit', scheme: 'orbit', version: '1.2.3',
    ios: { bundleIdentifier: 'org.useorbit.app', buildNumber: '42', supportsTablet: true },
  })
  await compileModsAsync(configured, { projectRoot, platforms: ['ios'] })
  const targetRoot = join(projectRoot, 'ios/OrbitWidgetExtension')
  const manifest = plist.parse(readFileSync(join(targetRoot, 'Info.plist'), 'utf8')) as { UIAppFonts?: string[] }
  return {
    targetRoot,
    postScriptFonts: (manifest.UIAppFonts ?? []).map((font) => postScriptFontName(readFileSync(join(targetRoot, font)))),
    strings: {
      en: parseStrings(readFileSync(join(targetRoot, 'en.lproj/Localizable.strings'), 'utf8')),
      'pt-BR': parseStrings(readFileSync(join(targetRoot, 'pt-BR.lproj/Localizable.strings'), 'utf8')),
    },
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  }
}

export function parseXmlColors(xml: string): Map<string, string> {
  const colors = new Map<string, string>()
  let currentName: string | undefined
  let currentValue = ''
  const parser = new SaxesParser()
  parser.on('opentag', (tag) => { if (tag.name === 'color') { currentName = String(tag.attributes.name); currentValue = '' } })
  parser.on('text', (text) => { if (currentName) currentValue += text })
  parser.on('closetag', (tag) => {
    if (tag.name === 'color' && currentName) { colors.set(currentName, currentValue.trim()); currentName = undefined }
  })
  parser.write(xml).close()
  return colors
}

export function parseSvgElements(svg: string): { tag: string; attributes: Record<string, string> }[] {
  const elements: { tag: string; attributes: Record<string, string> }[] = []
  const parser = new SaxesParser()
  parser.on('opentag', (tag) => {
    elements.push({ tag: tag.name, attributes: Object.fromEntries(Object.entries(tag.attributes).map(([k, v]) => [k, String(v)])) })
  })
  parser.write(svg).close()
  return elements
}

const androidDimensPath = join(dirname(fileURLToPath(import.meta.url)), '../../modules/orbit-widget/android/src/main/res/values/widget_dimens.xml')

export function parseXmlDimensions(xml: string): Map<string, number> {
  const dimensions = new Map<string, number>()
  let currentName: string | undefined
  let currentValue = ''
  const parser = new SaxesParser()
  parser.on('opentag', (tag) => { if (tag.name === 'dimen') { currentName = String(tag.attributes.name); currentValue = '' } })
  parser.on('text', (text) => { if (currentName) currentValue += text })
  parser.on('closetag', (tag) => {
    if (tag.name !== 'dimen' || !currentName) return
    const match = /^(\d+(?:\.\d+)?)(?:dp|sp)$/.exec(currentValue.trim())
    if (!match) throw new Error(`Unreadable Android dimension ${currentName}: ${currentValue}`)
    dimensions.set(currentName, Number(match[1]))
    currentName = undefined
  })
  parser.write(xml).close()
  return dimensions
}

export function androidWidgetDimension(): (name: string) => number {
  const dimensions = parseXmlDimensions(readFileSync(androidDimensPath, 'utf8'))
  return (name) => {
    const value = dimensions.get(name)
    if (value === undefined) throw new Error(`Android widget_dimens.xml has no ${name}`)
    return value
  }
}

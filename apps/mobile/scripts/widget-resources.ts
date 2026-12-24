import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SaxesParser } from 'saxes'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const widgetResourceDirectory = path.join(
  path.resolve(scriptDirectory, '..'),
  'modules/orbit-widget/android/src/main/res',
)

function parseNamedResources(source: string, elementName: 'color' | 'string' | 'dimen') {
  const resources = new Map<string, string>()
  let currentName: string | undefined
  let currentText = ''
  let pluralName: string | undefined
  const parser = new SaxesParser()

  parser.on('opentag', tag => {
    if (tag.name === 'plurals') pluralName = String(tag.attributes.name)
    if (tag.name === 'item' && tag.attributes.quantity === 'other' && pluralName) {
      currentName = pluralName
      currentText = ''
      return
    }
    if (tag.name !== elementName) return
    currentName = String(tag.attributes.name)
    currentText = ''
  })
  parser.on('text', text => {
    if (currentName) currentText += text
  })
  parser.on('closetag', tag => {
    if (tag.name === 'plurals') pluralName = undefined
    if ((tag.name !== elementName && tag.name !== 'item') || !currentName) return
    resources.set(currentName, currentText)
    currentName = undefined
  })
  parser.write(source).close()

  return resources
}

/** The strings, colors and dimensions of the Android widget, which the iPhone widget tests compare with the SwiftUI files. */
export async function loadWidgetResources(locale: 'en' | 'pt-rBR', mode: 'light' | 'dark') {
  const stringsDirectory = locale === 'en' ? 'values' : 'values-pt-rBR'
  const colorsDirectory = mode === 'light' ? 'values' : 'values-night'
  const [stringsSource, colorsSource, dimensionsSource] = await Promise.all([
    readFile(path.join(widgetResourceDirectory, stringsDirectory, 'widget_strings.xml'), 'utf8'),
    readFile(path.join(widgetResourceDirectory, colorsDirectory, 'widget_colors.xml'), 'utf8'),
    readFile(path.join(widgetResourceDirectory, 'values', 'widget_dimens.xml'), 'utf8'),
  ])
  return {
    strings: parseNamedResources(stringsSource, 'string'),
    colors: parseNamedResources(colorsSource, 'color'),
    dimensions: parseNamedResources(dimensionsSource, 'dimen'),
  }
}

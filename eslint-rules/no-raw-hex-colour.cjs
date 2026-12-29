// A four digit number after # is an issue, not a colour.
const HEX_RE = /(?:^|[\s(,:])#(?:[0-9a-f]{3}|(?![0-9]{4}(?![0-9a-f]))[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})(?=$|[\s),;])/i
const SCOPE_RE = /\/apps\/(?:web|mobile)\/(?:components|app)\//
const PICTURE_RE = /\/(?:share|milestone-share)\//

function inScope(filename) {
  const path = filename.replaceAll('\\', '/')
  return SCOPE_RE.test(path) && !PICTURE_RE.test(path)
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Ban a raw hex colour in the components and screens of the apps. A colour comes from one token in `packages/shared/src/theme`.',
    },
    schema: [],
    messages: {
      noRawHex:
        'A raw hex colour here is a second copy of a value. Read it from a token of `packages/shared/src/theme` (on the web, its CSS variable). Only `share/` and `milestone-share/` draw a picture with fixed colours.',
    },
  },
  create(context) {
    if (!inScope(context.filename ?? context.getFilename())) return {}
    const report = (node, raw) => {
      if (typeof raw === 'string' && HEX_RE.test(raw)) context.report({ node, messageId: 'noRawHex' })
    }
    return {
      Literal(node) {
        report(node, node.value)
      },
      TemplateElement(node) {
        report(node, node.value?.cooked ?? node.value?.raw)
      },
      JSXText(node) {
        report(node, node.value)
      },
    }
  },
}

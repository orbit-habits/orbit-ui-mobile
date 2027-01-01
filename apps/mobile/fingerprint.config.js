const { readFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = {
  extraSources: [{
    type: 'contents',
    id: 'true-sheet-android-patch',
    contents: readFileSync(join(__dirname, '../../patches/@lodev09+react-native-true-sheet+4.0.1.patch')),
    reasons: ['The native Android sheet uses this patch.'],
  }],
}

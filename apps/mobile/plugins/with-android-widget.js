const { AndroidConfig, withAndroidManifest } = require('@expo/config-plugins')
const { widgetApiBase } = require('./widget-api-base')

// OrbitWidgetService.kt reads this key from the application meta-data.
const API_BASE_KEY = 'org.useorbit.app.widget.API_BASE'

function withAndroidWidget(config) {
  return withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults)
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, API_BASE_KEY, widgetApiBase(config.android?.package))
    return mod
  })
}

module.exports = withAndroidWidget

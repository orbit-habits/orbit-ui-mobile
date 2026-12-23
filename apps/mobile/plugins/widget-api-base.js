// The one host rule of the home-screen widgets: a widget fetches from the API that its own build signs in on (#2714).
const STAGING_API = 'https://api-staging.useorbit.org'
const PRODUCTION_API = 'https://api.useorbit.org'

/** `applicationId` is the iOS bundle identifier or the Android package of the build. */
function widgetApiBase(applicationId) {
  if (!applicationId) throw new Error('The widget API host needs the application id of the build')
  return applicationId.endsWith('.staging') ? STAGING_API : PRODUCTION_API
}

module.exports = { widgetApiBase }

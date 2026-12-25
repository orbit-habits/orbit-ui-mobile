// Finishes the Google page that Chrome shows, as a person who chose an account (`withGooglePage` in `factory/app.mjs`).
const response = http.post(`${GOOGLE_PAGE_FIXTURE}/finish`, { body: '{}' })
if (response.status !== 200) throw new Error(`Could not finish the Google page: ${response.status} ${response.body}`)
output.googleState = json(response.body).state

// Outputs a day of this month that is not today, which opens its own page in the month: yesterday, or tomorrow on the 1st.
// `weekday` and `month` are its English names, `day` its number in the month. The day label of the grid reads "Thursday, December 24, ...".
const now = new Date()
const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() === 1 ? 2 : now.getDate() - 1, 12)
output.day = String(date.getDate())
output.weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()]
output.month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][date.getMonth()]
// `zone` finds the place of the time zone of the phone in the sentence of Settings, which names it with its accents ("São Paulo" for America/Sao_Paulo).
output.zone = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' ').replace(/[aeiou]/gi, '.')

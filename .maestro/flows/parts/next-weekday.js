// Outputs the next Tuesday or Thursday after today, so the month shows a day that is still to come. `day` is its number in the month, `weekday` its English name, `sameMonth` tells if it is in this month.
// `TODAY` (YYYY-MM-DD) is the day of the phone when the factory moved its clock, because this script runs with the clock of the computer.
const [year, month, dayOfMonth] = typeof TODAY === 'undefined' ? [] : TODAY.split('-').map(Number)
const now = typeof TODAY === 'undefined' ? new Date() : new Date(year, month - 1, dayOfMonth, 12)
let ahead = 1
while (![2, 4].includes(new Date(now.getTime() + ahead * 86400000).getDay())) ahead += 1
const date = new Date(now.getTime() + ahead * 86400000)
output.day = String(date.getDate())
output.weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()]
output.sameMonth = date.getMonth() === now.getMonth()

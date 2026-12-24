// Outputs the next Tuesday or Thursday after today, so the month shows a day that is still to come. `day` is its number in the month, `weekday` its English name, `sameMonth` tells if it is in this month.
const now = new Date()
let ahead = 1
while (![2, 4].includes(new Date(now.getTime() + ahead * 86400000).getDay())) ahead += 1
const date = new Date(now.getTime() + ahead * 86400000)
output.day = String(date.getDate())
output.weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()]
output.sameMonth = date.getMonth() === now.getMonth()

// Outputs the day two days after today, so a habit on its weekday starts later than today in every time zone. `day` is its number in the month, `weekday` its English name.
const date = new Date(Date.now() + 2 * 86400000)
output.day = String(date.getDate())
output.weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()]

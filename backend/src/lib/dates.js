// Dates are plain text like "2027-07-05", in Pakistan time, so an evening record never lands on the wrong day.
const pakistanDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' });

export const today = (time = new Date()) => pakistanDay.format(time);
export const dateText = (date) => (date ? date.split('-').reverse().join('/') : '');
export const addDays = (date, days) => new Date(Date.parse(date) + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// A date and a credit term after it. A month ends on the same day of the later month, or on its last day: 31 January and 1 month is 28 February.
export function addTerm(date, { term, unit }) {
  if (unit !== 'Month') return addDays(date, unit === 'Week' ? 7 * term : term);
  const [year, month, day] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + term, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + term, Math.min(day, last))).toISOString().slice(0, 10);
}

// The accounting year that holds a date: 1 July to 30 June.
export function accountingYear(date) {
  const year = Number(date.slice(0, 4)) - (date.slice(5) < '07-01' ? 1 : 0);
  return { name: `${year}-${String(year + 1).slice(2)}`, startDate: `${year}-07-01`, endDate: `${year + 1}-06-30` };
}

const TIME_ZONE = 'Asia/Karachi';
const dateTime = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });

export const formatDateTime = (value) => dateTime.format(new Date(value)).replace(',', '');
// "2026-12-24" to "24/12/2026"
export const formatDate = (day) => (day ?? '').split('-').reverse().join('/');
export const today = (time) => isoDay.format(time ? new Date(time) : new Date());

// One change from the audit trail, as a sentence.
export function describeChange({ field, old, new: current }) {
  if (!old) return `${field}: ${current}`;
  if (!current) return `${field}: ${old} removed`;
  return `${field}: ${old} changed to ${current}`;
}

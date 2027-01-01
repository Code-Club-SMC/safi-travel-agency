// "0300-1234567", "+92 300 1234567" and "0092 300 1234567" to "923001234567", which is how WhatsApp wants it. Empty when it cannot be a number.
// shortcut: a number without a country code is taken as one from Pakistan, ask for the country when the agency gets branches abroad
export function whatsAppNumber(text) {
  const digits = String(text ?? '').replace(/\D/g, '');
  const isFull = String(text ?? '').trim().startsWith('+') || digits.startsWith('00');
  const full = isFull ? digits.replace(/^00/, '') : digits.startsWith('0') ? `92${digits.slice(1)}` : digits.length === 10 && digits.startsWith('3') ? `92${digits}` : digits;
  return /^[1-9]\d{9,14}$/.test(full) ? full : '';
}

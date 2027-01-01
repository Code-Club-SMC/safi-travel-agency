const query = (number, text) => `?phone=${number}&text=${encodeURIComponent(text)}`;
export const openWhatsAppWeb = (number, text) => window.open(`https://web.whatsapp.com/send${query(number, text)}`, '_blank', 'noopener');

// Opens the WhatsApp app with the message ready. A browser never says whether there is such an app, but this page loses the focus when one opens.
// So when it still has the focus after a moment, WhatsApp Web opens instead.
// shortcut: somebody who leaves the browser's own question open for longer gets WhatsApp Web as well, use the WhatsApp API when the agency has one
export function openWhatsApp(number, text) {
  let left = false;
  const leave = () => { left = true; };
  window.addEventListener('blur', leave);
  document.addEventListener('visibilitychange', leave);
  window.location.href = `whatsapp://send${query(number, text)}`;
  setTimeout(() => {
    window.removeEventListener('blur', leave);
    document.removeEventListener('visibilitychange', leave);
    if (!left && document.hasFocus()) openWhatsAppWeb(number, text);
  }, 1500);
}

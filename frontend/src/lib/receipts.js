// The five pages of receipts and payments. They share one form; `purposes` are what each page can record.
export const RECEIPT_PAGES = [
  { name: 'customer-receipts', title: 'Customer receipts', what: 'customer receipt', party: 'customer', partyLabel: 'Receipt from', amountLabel: 'Received amount', purposes: ['customer-receipt'] },
  { name: 'customer-payments', title: 'Customer payments', what: 'customer payment', party: 'customer', partyLabel: 'Payment to', amountLabel: 'Payment amount', purposes: ['customer-payment'] },
  { name: 'supplier-receipts', title: 'Supplier receipts', what: 'supplier receipt', party: 'supplier', partyLabel: 'Receipt from', amountLabel: 'Received amount', purposes: ['supplier-receipt'] },
  { name: 'supplier-payments', title: 'Supplier payments', what: 'supplier payment', party: 'supplier', partyLabel: 'Pay to', amountLabel: 'Payment amount', purposes: ['supplier-payment'] },
  { name: 'other-receipts', title: 'Other receipts', what: 'receipt', amountLabel: 'Amount' },
];
export const receiptPage = (purpose) => RECEIPT_PAGES.find((page) => page.purposes?.includes(purpose)) ?? RECEIPT_PAGES.at(-1);
export const RECEIPT_RIGHTS = RECEIPT_PAGES.map((page) => `${page.name}:view`);

export const CHEQUE_STATUSES = ['Cleared', 'Processing', 'In transit'];
export const PAYMENT_MODES = ['Bank', 'POS', 'Credit card', 'Cash'];

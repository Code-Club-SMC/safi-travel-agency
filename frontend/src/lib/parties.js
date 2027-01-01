import { formatAmount } from '@/lib/money';

// The four kinds of people and businesses that have a ledger account of their own.
export const PARTIES = {
  customer: { kind: 'customer', name: 'customers', title: 'Customers', what: 'customer' },
  supplier: { kind: 'supplier', name: 'suppliers', title: 'Suppliers', what: 'supplier' },
  officer: { kind: 'officer', name: 'sales-officers', title: 'Sales officers', what: 'sales officer' },
  staff: { kind: 'staff', name: 'staff', title: 'Staff', what: 'staff member' },
};

// A customer's invoice is owed to us, and a supplier's invoice is owed by us. A refund is the other way round.
export const isOwedToUs = (kind, type) => (kind === 'customer') === (type === 'Invoice');
export const typeOf = (kind, owedToUs) => (isOwedToUs(kind, 'Invoice') === owedToUs ? 'Invoice' : 'Refund');

// A balance in words. Above zero they owe us, and below zero we owe them.
export const standing = (balance, show) => (balance ? `${balance > 0 ? 'They owe us' : 'We owe them'} ${show(Math.abs(balance))}` : 'Settled');
export const showForeign = (currency) => (amount) => `${currency.code} ${formatAmount(amount, currency.precision, currency.precision)}`;

// The two sides of an opening amount, in words.
export const OWED_SIDES = [{ value: 'debit', label: 'They owe us' }, { value: 'credit', label: 'We owe them' }];

// The four Excel imports.
export const IMPORTS = [
  { name: 'customers', title: 'Import customers', what: 'customers' },
  { name: 'customer-openings', title: 'Import customer opening invoices', what: 'opening invoices' },
  { name: 'suppliers', title: 'Import suppliers', what: 'suppliers' },
  { name: 'supplier-openings', title: 'Import supplier opening invoices', what: 'opening invoices' },
];

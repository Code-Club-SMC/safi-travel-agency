// Filters and columns that more than one report uses.
import { Link } from 'react-router';
import { formatDate } from '@/lib/format';
import { PARTIES } from '@/lib/parties';

export const choices = (...values) => values.map((value) => ({ value, label: value }));
export const currencyType = { name: 'currency', label: 'Currency type', type: 'select', first: 'Company', options: choices('Company', 'Branch', 'GOC') };
export const includeOpening = { name: 'includeOpening', label: 'Include opening balance', type: 'tick', first: true };

export function addressOf({ kind, document, party, type }) {
  if (kind === 'opening') return party ? partyAddress(party) : `/subsidiary-accounts/${document}`;
  if (type === 'Bounced cheque') return '/opening-cheques';
  if (kind === 'receipt') return `/receipts/${document}`;
  if (kind === 'refund') return `/${type === 'Opening refund' ? 'opening-refunds' : 'refund-invoices'}/${document}`;
  if (kind === 'invoice') return `/${type === 'PNR block' ? 'pnr-blocks' : 'sale-invoices'}/${document}`;
  return ['journal', 'closing', 'settlement'].includes(kind) ? `/journal-vouchers/${document}` : '';
}
export const partyAddress = ({ kind, _id }) => `/${PARTIES[kind].name}/${_id}`;
export const column = {
  date: { label: 'Date', text: (row) => formatDate(row.date), width: 12, className: 'whitespace-nowrap' },
  type: { label: 'Type', text: (row) => row.type },
  branch: { label: 'Branch code', text: (row) => row.branchCode, width: 12 },
  number: {
    label: 'Transaction no.',
    className: 'whitespace-nowrap',
    text: (row) => row.number,
    view: (row) => (row.document && addressOf(row) ? <Link to={addressOf(row)} className="text-primary underline-offset-4 hover:underline">{row.number}</Link> : row.number),
  },
  reference: { label: 'Reference code', text: (row) => row.reference },
  cheque: { label: 'Cheque no.', text: (row) => row.chequeNumber },
  pnr: { label: 'PNR', text: (row) => row.pnr, width: 10 },
  ticket: { label: 'Ticket no.', text: (row) => row.ticketNumber },
  passenger: { label: 'Pax detail', text: (row) => row.passenger },
  description: { label: 'Description', text: (row) => row.description, width: 40, className: 'min-w-40' },
  remarks: { label: 'Remarks', text: (row) => row.remarks, width: 24 },
  debit: { label: 'Debit', amount: (row) => row.debit },
  credit: { label: 'Credit', amount: (row) => row.credit },
  balance: { label: 'Balance', amount: (row) => row.balance, balance: true, width: 24 },
};
export const pick = (...names) => names.map((name) => column[name]);

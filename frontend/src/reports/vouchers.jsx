// The reports about vouchers, receipts, cash and banks. Each one only describes its filters and columns; the server works out the figures.
import { choices, column, currencyType, includeOpening, pick } from '@/reports/columns';
import { showZero, WithAccounts } from '@/reports/finance';
import { summaryLabel, voucherNumber, WithParties } from '@/reports/parties';
import { ReportPage } from '@/reports/ReportPage';
import { formatDate } from '@/lib/format';
import { useMoney } from '@/hooks/useLedger';

const accountCode = { label: 'Account code', text: (row) => row.accountCode, width: 14 };
const accountTitle = { label: 'Account title', text: (row) => row.accountTitle, width: 34, className: 'min-w-40' };
const accountBoth = { label: 'Account', text: (row) => [row.accountCode, row.accountTitle].filter(Boolean).join(' '), width: 40, className: 'min-w-48' };
const voucherType = { label: 'Voucher type', text: (row) => row.type };
const isReceiptKind = ({ kind }) => kind === 'Payment' || kind === 'Receipt';
const typeFilter = (name, label, types) => ({ name, label, type: 'select', emptyLabel: 'All', options: types.map((type) => ({ value: type._id, label: type.title })) });

// ---------- Cash and banks ----------
// Every other account of the entry on a line of its own.
function OtherAccounts({ others = [] }) {
  const money = useMoney();
  return others.map((other) => <span key={other._id} className="flex justify-between gap-4"><span>{other.code} {other.title}</span><span className="whitespace-nowrap">{money(other.amount)}</span></span>);
}
export function CashBankBook() {
  const money = useMoney();
  const otherAccount = { label: 'Other account', width: 50, className: 'min-w-64', text: (row) => (row.others ?? []).map((other) => `${other.code} ${other.title}: ${money(other.amount)}`).join('\n'), view: (row) => <OtherAccounts others={row.others} /> };
  return (
    <WithAccounts title="Cash and bank book">
      {({ account, moneyControls }) => (
        <ReportPage
          title="Cash and bank book"
          path="/reports/cash-bank-book"
          size={100}
          filters={[account({ required: true }, (item) => item.path.some((id) => moneyControls.includes(id))), includeOpening, showZero]}
          columns={[...pick('date', 'number', 'cheque', 'description'), otherAccount, ...pick('debit', 'credit', 'balance')]}
          empty="Nothing was posted to this account in this period."
        />
      )}
    </WithAccounts>
  );
}

export function BankReconciliation() {
  const columns = (applied, { currency, precision }, { table }) => {
    const amounts = [{ label: 'Amount', amount: (row) => row.amount, zero: true }, ...(currency ? [{ label: `In ${currency}`, amount: (row) => row.foreign, precision, zero: true }] : [])];
    if (table === 'summary') return [summaryLabel, ...amounts];
    return [
      { ...column.date, label: 'Voucher date' }, voucherNumber, column.cheque, { label: 'Cheque status', text: (row) => row.chequeStatus }, column.description, ...amounts, column.remarks,
    ];
  };
  return (
    <WithAccounts title="Bank reconciliation">
      {({ account, setup }) => (
        <ReportPage
          title="Bank reconciliation"
          path="/reports/bank-reconciliation"
          filters={[
            account({ required: true }, (item) => item.path.includes(setup.bank)),
            { name: 'chequeStatus', label: 'Cheque status', type: 'select', emptyLabel: 'All', options: choices('Processing', 'In transit') }, currencyType,
          ]}
          columns={columns}
          empty="Nothing is waiting here."
        />
      )}
    </WithAccounts>
  );
}

// ---------- Vouchers ----------
export const AllVouchers = () => (
  <WithAccounts title="All vouchers statement">
    {({ account, voucherTypes }) => (
      <ReportPage
        title="All vouchers statement"
        path="/reports/all-vouchers"
        size={100}
        filters={[account(), typeFilter('voucherType', 'Voucher type', voucherTypes.filter((type) => !isReceiptKind(type))), typeFilter('allocationVoucherType', 'Allocation voucher type', voucherTypes.filter(isReceiptKind))]}
        columns={[column.date, accountCode, voucherNumber, voucherType, accountTitle, column.description, column.debit, column.credit]}
        signatures={['Received by', 'Prepared by', 'Director']}
        empty="No voucher was posted in this period."
      />
    )}
  </WithAccounts>
);

export const VouchersByChequeStatus = () => (
  <WithAccounts title="Vouchers by cheque status">
    {({ account, voucherTypes }) => (
      <ReportPage
        title="Vouchers by cheque status"
        path="/reports/vouchers-by-cheque-status"
        size={100}
        filters={[account(), typeFilter('voucherType', 'Voucher type', voucherTypes), { name: 'chequeStatus', label: 'Cheque status', type: 'select', required: true, options: choices('Cleared', 'Processing', 'In transit', 'Bounced') }]}
        columns={[{ label: 'No.', text: (row) => row.no, width: 6 }, column.date, voucherNumber, voucherType, column.cheque, { ...column.reference, label: 'Reference no.' }, column.description, accountBoth, column.debit, column.credit]}
        empty="No voucher in this period has this cheque status."
      />
    )}
  </WithAccounts>
);

// ---------- Receipts and payments of customers ----------
function CustomerMoney({ title, name, isSummary, what }) {
  return (
    <WithParties title={title}>
      {({ money }) => (
        <ReportPage
          title={title}
          path={`/reports/${name}`}
          size={100}
          filters={[{ name: 'number', label: 'Voucher number' }, money(), currencyType]}
          columns={isSummary
            ? [accountCode, { ...accountTitle, width: 44 }, { label: 'Amount', amount: (row) => row.amount }]
            : [column.date, voucherNumber, column.cheque, { ...column.reference, label: 'Reference no.' }, column.description, accountBoth, column.debit, column.credit]}
          empty={`No customer ${what} was posted in this period.`}
        />
      )}
    </WithParties>
  );
}
export const CustomerReceiptStatement = () => <CustomerMoney title="Customer receipt statement" name="customer-receipt-statement" what="receipt" />;
export const CustomerReceiptSummary = () => <CustomerMoney title="Customer receipt summary" name="customer-receipt-summary" what="receipt" isSummary />;
export const CustomerPaymentStatement = () => <CustomerMoney title="Customer payment statement" name="customer-payment-statement" what="payment" />;
export const CustomerPaymentSummary = () => <CustomerMoney title="Customer payment summary" name="customer-payment-summary" what="payment" isSummary />;

// ---------- Account reconciliation ----------
const FILE_COLUMNS = [
  { key: 'date', label: 'Date', sample: '05/07/2027' }, { key: 'number', label: 'Document no.', required: true, sample: 'INV-101' }, { key: 'description', label: 'Description', sample: 'Three tickets' },
  { key: 'debit', label: 'Debit', required: true, sample: '45000' }, { key: 'credit', label: 'Credit', required: true, sample: '' },
];
export function AccountReconciliation() {
  const columns = (applied, { precision }, { table }) => {
    const amounts = [['Our ledger', 'ours'], ['Their file', 'theirs'], ['Difference', 'difference']].map(([label, key]) => ({ label, amount: (row) => row[key], precision, zero: key === 'difference' }));
    if (table === 'proof') return [summaryLabel, ...amounts];
    const day = (label, key, group) => ({ label, group, text: (row) => formatDate(row[key]), width: 12, className: 'whitespace-nowrap' });
    return [day('Date', 'date', 'Our ledger'), { label: 'Document no.', group: 'Our ledger', text: (row) => row.number }, day('Date', 'theirDate', 'Their file'), { label: 'Document no.', group: 'Their file', text: (row) => row.theirNumber }, column.description, ...amounts];
  };
  return (
    <WithParties title="Account reconciliation">
      {({ supplier }) => (
        <ReportPage
          title="Account reconciliation"
          path="/reports/account-reconciliation"
          filters={[
            supplier({ required: true }),
            { name: 'file', label: 'File', type: 'file', required: true, columns: FILE_COLUMNS, maxRows: 5000, sample: 'account-reconciliation', hint: 'Their ledger of our account, with a debit for what we owe them. Its first row is "Opening balance" and its last is "Closing balance", written as the document no.' },
            currencyType,
          ]}
          columns={columns}
          empty="Nothing to compare in this period."
        />
      )}
    </WithParties>
  );
}

// The ledger of a customer as a file in that same shape, for the customer to compare with their own books.
async function saveLedgerFile({ rows, precision, subtitle }) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const text = (value) => (value ? { value, type: String } : null);
  const amount = (paisa) => (paisa ? { value: paisa / 10 ** precision, type: Number, format: precision ? `#,##0.${'0'.repeat(precision)}` : '#,##0' } : null);
  const sheet = [
    FILE_COLUMNS.map(({ label }) => ({ value: label, fontWeight: 'bold' })),
    ...rows.map((row) => [text(formatDate(row.date)), text(row.number), text(row.description), amount(row.debit), amount(row.credit)]),
  ];
  await writeExcelFile(sheet, { columns: [12, 20, 44, 16, 16].map((width) => ({ width })) }).toFile(`ledger-${subtitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}.xlsx`);
}
export const ReconciliationFile = () => (
  <WithParties title="Account reconciliation, generate">
    {({ customer }) => (
      <ReportPage
        title="Account reconciliation, generate"
        path="/reports/reconciliation-file"
        runLabel="Generate"
        size={100}
        filters={[customer({ required: true }), { name: 'dateType', label: 'Date type', type: 'select', first: 'Adjustment date', options: choices('Invoice date', 'Adjustment date') }, currencyType]}
        columns={(applied, { precision }) => [column.date, { label: 'Document no.', text: (row) => row.number }, column.reference, column.description, { label: 'Debit', amount: (row) => row.debit, precision }, { label: 'Credit', amount: (row) => row.credit, precision }]}
        download={{ label: 'File for the customer', make: saveLedgerFile }}
        empty="Nothing was posted to this customer in this period."
      />
    )}
  </WithParties>
);

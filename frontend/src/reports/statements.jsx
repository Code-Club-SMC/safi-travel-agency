// The positions, ageing and statements of customers and suppliers. Each one only describes its filters and columns; the server works out the figures.
import { useMe } from '@/hooks/useMe';
import { formatDate, today } from '@/lib/format';
import { choices, column, currencyType, includeOpening } from '@/reports/columns';
import { dateType, documentType, invoiceNumber, partyName, PartyReport, summaryLabel, voucherNumber } from '@/reports/parties';
import { ReportPage } from '@/reports/ReportPage';

const tick = (name, label, more) => ({ name, label, type: 'tick', ...more });
const anyDateType = { ...dateType, required: false };
const showZero = tick('showZero', 'Show zero');
const code = (label) => ({ label, text: (row) => row.code, width: 14 });
const phone = (label) => ({ label, text: (row) => row.phone });
const branch = (label) => ({ label, text: (row) => row.branchCode, width: 12 });
const debit = { label: 'Debit', amount: (row) => row.debit };
const credit = { label: 'Credit', amount: (row) => row.credit };
const limit = (label) => ({ label, amount: (row) => row.creditLimit, zero: true });
const limitLeft = (label) => ({ label, amount: (row) => row.limitLeft, zero: true });
const nothing = (who) => `No ${who} has a balance or a posting in this period.`;

// ---------- Positions ----------
const balance = (label, key, more) => ({ label, amount: (row) => row[key], balance: true, ...more });
const different = balance('Dated differently', 'different');
const positionTicks = [includeOpening, tick('showZero', 'Show zero', { first: true }), tick('debitBalance', 'Debit balance'), tick('creditBalance', 'Credit balance')];
const highest = tick('highestOutstanding', 'Highest outstanding');
const customerPosition = ({ customer }) => [anyDateType, customer(), currencyType, ...positionTicks, highest];
export const CustomerPosition = () => (
  <PartyReport title="Customer position" name="customer-position" filters={customerPosition} empty={nothing('customer')} columns={(applied) => [branch('Branch code'), code('Customer code'), partyName('Customer name'), phone('Phone'), ...byInvoiceDate(applied), debit, credit, limit('Credit limit'), limitLeft('Available limit')]} />
);
// By invoice date: what the documents of the period add up to, and what brings that to the balance of the ledger.
const byInvoiceDate = (applied) => (applied.dateType === 'Invoice date' ? [balance('By invoice date', 'listed'), different] : []);
const inGroup = (group, ...columns) => columns.map((one) => ({ ...one, group }));
export const CustomerPositionByCategory = () => (
  <PartyReport title="Customer position by category" name="customer-position-by-category" filters={customerPosition} empty={nothing('customer')} columns={(applied) => [code('Customer code'), partyName('Customer name'), ...byInvoiceDate(applied), ...inGroup('Closing', debit, credit), limit('Credit limit'), limitLeft('Credit limit left'), phone('Contact number')]} />
);
export const SupplierPosition = () => (
  <PartyReport title="Supplier position" name="supplier-position" filters={({ supplier }) => [anyDateType, supplier(), currencyType, ...positionTicks]} empty={nothing('supplier')} columns={(applied) => [code('Code'), partyName('Name'), ...byInvoiceDate(applied), debit, credit]} />
);

const pair = (group, [first, one], [second, other]) => [{ group, label: first, amount: (row) => row[one] }, { group, label: second, amount: (row) => row[other] }];
export const detailColumns = [
  branch('Branch'), code('Code'), partyName('Name'),
  ...pair('Opening', ['Debit', 'openingDebit'], ['Credit', 'openingCredit']), ...pair('Ticket', ['Sale', 'ticketSale'], ['Refund', 'ticketRefund']), ...pair('Tour', ['Sale', 'tourSale'], ['Refund', 'tourRefund']),
  ...pair('Voucher', ['Receipt', 'receipt'], ['Payment', 'payment']), ...pair('Journal adjustment', ['Debit', 'journalDebit'], ['Credit', 'journalCredit']), ...pair('Closing', ['Debit', 'closingDebit'], ['Credit', 'closingCredit']), phone('Phone'),
];
export const CustomerPositionDetail = () => <PartyReport title="Customer position detail" name="customer-position-detail" filters={({ customer }) => [customer()]} columns={detailColumns} empty={nothing('customer')} />;
export const SupplierPositionDetail = () => <PartyReport title="Supplier position detail" name="supplier-position-detail" filters={({ supplier }) => [supplier()]} columns={detailColumns} empty={nothing('supplier')} />;

export const CustomerFullPosition = () => (
  <PartyReport
    title="Customer full position"
    name="customer-full-position"
    numbered
    filters={({ customer, customerType }) => [customer(), customerType()]}
    columns={[code('Customer code'), partyName('Customer name'), { label: 'Type', text: (row) => row.type }, balance('Opening', 'opening'), balance('Activity', 'activity'), balance('Closing', 'closing'), limit('Credit limit'), limitLeft('Limit left')]}
    empty={nothing('customer')}
  />
);

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });
const thisYear = Number(today().slice(0, 4));
const YEARS = Array.from({ length: 8 }, (_, index) => String(thisYear - index));
export const CustomerPositionByMonth = () => (
  <PartyReport
    title="Customer position by month"
    name="customer-position-by-month"
    dated={false}
    filters={({ customer }) => [{ name: 'year', label: 'Year', type: 'select', required: true, first: YEARS[0], options: choices(...YEARS) }, customer(), currencyType]}
    columns={[partyName('Customer name'), ...Array.from({ length: 12 }, (_, month) => ({ label: monthName.format(new Date(Date.UTC(2027, month, 1))), amount: (row) => row.months[month], width: 14 }))]}
    empty="No customer had a balance in this year."
  />
);

const ticked = { first: true };
export const CustomerExposure = () => (
  <PartyReport
    title="Customer exposure"
    name="customer-exposure"
    filters={({ officer, customer }) => [dateType, officer(), customer(), tick('includeOpening', 'Include opening balance', ticked), tick('onlyActivity', 'Show only activity', ticked), tick('onlyReceipts', 'Show only receipts', ticked), tick('onlyClosing', 'Show only closing', ticked), tick('highestOutstanding', 'Highest outstanding', ticked)]}
    columns={(applied) => [partyName('Client or SPO name'), balance('Opening balance', 'opening'), { label: 'Receipts', amount: (row) => row.receipts }, balance('Net opening', 'netOpening'), balance('Activity in the period', 'activity'), ...(applied.dateType === 'Invoice date' ? [different] : []), balance('Closing balance', 'closing')]}
    empty={nothing('customer')}
  />
);

// ---------- Ageing ----------
const ages = (labels) => labels.map((label, index) => ({ label, amount: (row) => row.ages[index] }));
const unadjusted = { label: 'Un-adjusted vouchers', amount: (row) => row.unadjusted };
// Only in another currency than the company's: paid at another rate than it was billed.
const rounding = ({ currency }) => (['Branch', 'GOC'].includes(currency) ? [balance('Exchange rate difference', 'rounding')] : []);
const nothingOpen = 'Nothing is open on this date.';
export const CustomerAgeing = () => (
  <PartyReport
    title="Customer ageing"
    name="customer-ageing"
    filters={({ customer }) => [customer()]}
    columns={[code('Client code'), partyName('Client title'), ...ages(['7', '15', '30', '60', '90', '120', 'Over 120']).map((one) => ({ ...one, group: 'Days' })), { label: 'Total due', amount: (row) => row.due }, unadjusted, balance('Balance', 'balance')]}
    empty={nothingOpen}
  />
);
export const ClientAgeing = () => (
  <PartyReport
    title="Client-wise ageing"
    name="client-ageing"
    filters={({ customer }) => [customer(), currencyType]}
    columns={(applied) => [code('Client code'), partyName('Client title'), balance('Balance', 'balance'), ...ages(['15 days', 'One month', 'Two months', 'Three months', 'Four months', 'One year', 'Over one year']), unadjusted, ...rounding(applied)]}
    empty={nothingOpen}
  />
);

const NUMBERS = Array.from({ length: 9 }, (_, index) => index + 1);
export const PeriodicOutstanding = () => (
  <ReportPage
    title="Periodic client outstanding"
    path="/reports/periodic-outstanding"
    dated={false}
    size={100}
    filters={[...NUMBERS.flatMap((number) => [['from', 'From'], ['to', 'To']].map(([name, label]) => ({ name: `${name}${number}`, label: number === 1 ? label : `${label}, period ${number}`, type: 'date', required: number === 1, ...(number === 1 && { first: today() }) }))), currencyType]}
    columns={(applied, { periods, rows }) => [
      partyName('Client'), { label: 'Opening debit', amount: (row) => row.openingDebit }, { label: 'Opening credit', amount: (row) => row.openingCredit },
      ...periods.map(({ from, to }, index) => ({ label: `${formatDate(from)} to ${formatDate(to)}`, amount: (row) => row.periods[index] })),
      ...(rows.some((row) => row.outside) ? [{ label: 'Outside the periods', amount: (row) => row.outside }] : []), unadjusted, ...rounding(applied), balance('Total', 'total'),
    ]}
    empty={nothingOpen}
  />
);

// What settled each invoice, for one or more customers, or one supplier.
export const invoiceColumns = (isSupplier) => (applied, data, { table }) => {
  if (table === 'vouchers') return [column.date, voucherNumber, column.reference, column.description, column.debit, column.credit];
  const [amount, money, adjustment] = isSupplier ? ['Supplier amount', 'Payment', 'Receipts and adjustments'] : ['Sale amount', 'Receipt', 'Adjustment'];
  const amounts = [[amount, 'original'], ['Refund', 'refund'], [money, 'money'], [adjustment, 'adjustment'], ['Balance', 'balance']];
  return [column.date, invoiceNumber, column.description, ...amounts.map(([label, key]) => ({ label, amount: (row) => row[key] })), { label: 'Days over', text: (row) => row.days, width: 10 }];
};
export const InvoiceAgeing = () => <PartyReport title="Invoice ageing" name="invoice-ageing" filters={({ customer }) => [customer(), showZero]} columns={invoiceColumns(false)} empty={nothingOpen} />;
export const SupplierAgeing = () => <PartyReport title="Supplier invoice ageing" name="supplier-ageing" filters={({ supplier }) => [supplier({ required: true }), showZero]} columns={invoiceColumns(true)} empty={nothingOpen} />;

// ---------- Statements ----------
const SERVICES = [['Ticket', 'Ticket'], ['Hotel', 'Hotel'], ['Transport', 'Transport'], ['Visa', 'Visa'], ['Insurance', 'Insurance'], ['General', 'Other service']];
const statementTicks = (who) => [
  ...SERVICES.map(([service, label]) => tick(`sale${service}`, label, { group: 'Sale', first: true })), ...SERVICES.map(([service, label]) => tick(`refund${service}`, label, { group: 'Refund', first: true })),
  ...[['showReceipts', `${who} receipt voucher`], ['showPayments', `${who} payment voucher`], ['showJournals', 'Journal voucher']].map(([name, label]) => tick(name, label, { group: 'Voucher', first: true })),
];
const statementFilters = (who, party) => (choose) => [
  anyDateType, choose[party]({ required: true }), { name: 'passenger', label: 'Passenger name' }, documentType,
  choose.list('visaType', 'Visa type', 'visaTypes'), choose.list('stockType', 'Stock type', 'ticketTypes'),
  choose.vendor('airline', 'Airline', 'Ticket'), choose.vendor('hotel', 'Hotel', 'Hotel'), choose.vendor('visaAgency', 'Visa agency', 'Visa'), choose.vendor('transport', 'Transport', 'Transport'), choose.vendor('insurance', 'Insurance', 'Insurance'), choose.vendor('generalVendor', 'General vendor', 'General'),
  { name: 'sort', label: 'Sort order', type: 'select', first: 'Ascending', options: choices('Ascending', 'Descending') }, currencyType,
  tick('showFlightClass', 'Show flight class', { first: true }), tick('showPnr', 'Show PNR', { first: true }), tick('showRemarks', 'Show remarks'), includeOpening, ...statementTicks(who),
];
// `isShort` leaves out the adjustment date and the charges.
export const statementColumns = (isShort) => (applied, data, { key, table, charges = [] }) => {
  const adjustmentDate = isShort ? [] : [{ ...column.date, label: 'Adjustment date', text: (row) => formatDate(row.adjustmentDate) }];
  if (table === 'summary') return [summaryLabel, { label: 'Amount', amount: (row) => row.amount, zero: true }];
  if (table === 'vouchers') return [column.date, ...adjustmentDate, voucherNumber, column.cheque, { ...column.remarks, width: 40 }, column.debit, column.credit];
  const isTicket = key.endsWith('-Ticket');
  return [
    column.date, ...adjustmentDate, { ...invoiceNumber, label: 'Invoice' }, column.passenger,
    ...(isTicket && (isShort || applied.showFlightClass) ? [{ label: 'Class', text: (row) => row.flightClass, width: 10 }] : []), ...(isTicket && (isShort || applied.showPnr) ? [column.pnr] : []),
    column.description, ...(applied.showRemarks ? [column.remarks] : []),
    ...(isShort ? [] : charges.map((name) => ({ label: name, amount: (row) => row.charges?.[name], group: 'Charges' }))), { label: 'Net', amount: (row) => row.amount },
  ];
};
export const CustomerStatement = () => <PartyReport title="Customer account statement" name="customer-statement" filters={statementFilters('Customer', 'customer')} columns={statementColumns(false)} empty="Nothing to show." />;
export const SupplierStatement = () => <PartyReport title="Supplier account statement" name="supplier-statement" filters={statementFilters('Supplier', 'supplier')} columns={statementColumns(false)} empty="Nothing to show." />;
export const CustomerStatementShort = () => (
  <PartyReport title="Customer statement without breakup" name="customer-statement-short" filters={({ customer }) => [customer({ required: true }), includeOpening, ...statementTicks('Customer')]} columns={statementColumns(true)} empty="Nothing to show." />
);

// The reporting branches of the user, for a report about one document.
export function useBranchFilter() {
  const { data: me } = useMe();
  const branches = me.branches.filter((item) => me.reportingBranches.includes(item._id)).map((item) => ({ value: item._id, label: item.name }));
  return { name: 'branch', label: 'Branch', type: 'select', required: true, first: branches.some((item) => item.value === me.branch) ? me.branch : '', options: branches };
}
// Class and PNR always show here, because the report has no ticks for them.
export const oneInvoiceColumns = (applied, ...rest) => statementColumns(false)({ ...applied, showFlightClass: true, showPnr: true }, ...rest);
export function InvoicePayments() {
  const branch = useBranchFilter();
  return (
    <PartyReport
      title="Invoice payments"
      name="invoice-payments"
      dated={false}
      filters={({ supplier }) => [{ name: 'invoiceNumber', label: 'Invoice number', required: true, maxLength: 50 }, supplier({ required: true }), branch]}
      columns={oneInvoiceColumns}
      empty="None."
    />
  );
}

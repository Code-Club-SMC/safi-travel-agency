// The reports about refunds and voids, and those for settling with suppliers and airlines. The server works out the figures.
import { Ban, CalendarRange, FileCheck2, ListChecks, Mail, Percent, Plane, Printer, Scale, Ticket, TrendingDown, Undo2 } from 'lucide-react';
import { formatDate } from '@/lib/format';
import { BulkRefunds } from '@/pages/invoices/BulkInvoices';
import { choices, column, currencyType } from '@/reports/columns';
import { showZero } from '@/reports/finance';
import { dateType, documentType, invoiceNumber, invoiceType } from '@/reports/parties';
import { carried, client, count, day, fitted, group, maybe, money, named, needsInvoiceType, NOTHING, passenger, SERVICES, stockType, text, tick, ticket, ticketColumns } from '@/reports/sales';

const sector = text('Sector', 'sector');
const agentSigns = ['Agent', 'Airline accountant'];
const number = (label, key) => ({ label, text: (row) => row[key], width: 8, className: 'text-right' });
const airlineFilters = (choose) => [choose.supplier(), documentType, stockType(choose), choose.airline()];
// The end of every ticket table of the airlines. All of its columns add up to the net amount.
const rest = [money('Commission', 'commission'), maybe('KB', 'kb'), maybe('WHT', 'wht'), maybe('CC', 'cc'), maybe('Void charges', 'voids'), maybe('Other', 'other'), money('Net amount', 'net')];
const amounts = [text('Description', 'name', { width: 44, className: 'min-w-56' }), money('Amount', 'amount', { zero: true })];

const bothSides = ({ invoiceType: kind }) => {
  const [customers, suppliers] = kind === 'Refund' ? ['Payable to customer', 'Receivable from supplier'] : ['Receivable from customer', 'Payable to supplier'];
  const side = (name, key) => group(name, ...SERVICES.map(([service, label]) => money(label, `${key} ${service}`)), money('Total', key));
  return [column.date, invoiceNumber, named(text('Client', 'customer')), number('Adults', 'adults'), number('Children', 'children'), number('Infants', 'infants'), ...side(customers, 'receivable'), ...side(suppliers, 'payable'), maybe('Other payable', 'otherPayable'), money('Income', 'income')];
};
const netSales = fitted((applied, data, { table }) => [
  ...(table === 'summary' ? [text('Summary', 'name', { width: 28 }), count('Tickets')] : [named(ticket), text('Detail', 'sector')]),
  money('Fare', 'fare'), money('YQ', 'yq'), maybe('Other taxes', 'otherTaxes'), money('KB (incentive)', 'kb'), money('Commission', 'commission'), maybe('Other', 'other'), money('Net', 'net'),
]);
const fortnightly = (vendor, withType) => (applied) => {
  const side = (label, key) => group(label, ...[['Fare', 'fare'], ['Taxes', 'taxes'], ['Commission', 'commission'], ['KB', 'kb'], ['Net', 'net']].map(([name, part]) => money(name, `${key} ${part}`)));
  return [
    text(vendor, 'name', { width: 28, className: 'min-w-32' }), text('Code', 'code', { width: 9 }), ...(withType ? [text('Booking type', 'service')] : []), number('Sold', 'sold'), number('Refunded', 'refunded'),
    ...side('Sales', 'sales'), ...side('Refund', 'refund'), money('WHT', 'wht'), money('CC', 'cc'), money('Other', 'other'), money('Net amount', 'net'), ...(withType || applied.showAllocation ? [money('Allocated', 'allocated'), money(withType ? 'Payable' : 'Payable to airline', 'payable')] : []),
  ];
};
const pia = fitted((applied, data, { table }) => (table === 'due' ? [text('Description', 'name', { width: 28 }), money('Amount', 'net', { zero: true })] : [
  named(ticket), sector, { label: 'Stock type', text: (row) => (row.bold ? '' : row.isDomestic ? 'Domestic' : 'International') }, count('Tickets'), money('Fare', 'fare'), maybe('SP', 'sp'),
  ...['APT', 'FTT', 'CVT', 'CED', 'PK/YQ', 'PB', 'YI', 'YD', 'XZ', 'RN', 'SOTO', 'DADS'].map((name) => maybe(name, name)), maybe('XT/UXT', 'otherTaxes'), ...rest,
]));
const etihad = fitted(() => [
  named(ticket), day('Date of issue', 'issueDate'), sector, money('Fare', 'fare'), money('SP', 'sp'), ...['RG', 'YQ', 'YD', 'XZ'].map((name) => money(name, name)), money('Tax, others', 'otherTaxes'),
  { label: 'Commission %', text: ({ percent }) => (percent ? `${percent / 100}%` : ''), width: 11, className: 'text-right' }, money('Commission', 'commission'), maybe('KB', 'kb'), maybe('WHT', 'wht'), money('Refund charges', 'cc'), maybe('Void charges', 'voids'), maybe('Other', 'other'), money('Net amount', 'net'), column.remarks,
]);
const gulf = fitted(() => [
  invoiceNumber, named(ticket), sector, day('Issue date', 'issueDate'), money('Face value', 'fare'), money('Market fare', 'sold'), money('Commission', 'commission'), text('Class', 'flightClass'), text('Fare type', 'fareType'), text('Tour code', 'tourCode'),
  ...group('Local taxes', ...['APT', 'CVT/CED', 'PQ', 'YQ', 'YR'].map((name) => money(name, name)), money('WHT', 'wht')), money('International tax', 'otherTaxes'), maybe('SP', 'sp'), maybe('KB', 'kb'), maybe('CC', 'cc'), money('Void charges', 'voids'), maybe('Other', 'other'), money('Net amount', 'net'), column.remarks,
]);
const qatar = fitted(() => [
  invoiceNumber, named(ticket), sector, money('Gross fare', 'fare'), money('Commission', 'commission'), money('KB', 'kb'), { label: 'Net', amount: ({ money: sums }) => sums && (sums.fare ?? 0) - (sums.commission ?? 0) - (sums.kb ?? 0) },
  ...group('International', ...['FTT/APT', 'XU/OT', 'CVT/CED', 'YR', 'YQ', 'YD', 'XZ'].map((name) => money(name, name)), maybe('Other taxes', 'otherTaxes')),
  maybe('SP', 'sp'), maybe('WHT', 'wht'), maybe('Void', 'voids'), maybe('CC', 'cc'), maybe('Other', 'other'), money('Net total', 'net'), column.remarks,
]);

const BSP_COLUMNS = [
  { key: 'ticket', label: 'Ticket number', required: true, sample: '999-1234567890' }, { key: 'type', label: 'Type', sample: 'Sale' }, { key: 'issueDate', label: 'Issue date', sample: '05/08/2027' },
  { key: 'fare', label: 'Fare', sample: '25,000' }, { key: 'taxes', label: 'Taxes', sample: '6,500' }, { key: 'commission', label: 'Commission', sample: '1,250' }, { key: 'net', label: 'Net', required: true, sample: '30,375' },
];
const refundType = { name: 'refundType', label: 'Refund status', type: 'select', emptyLabel: 'All', options: choices('Issue', 'Pending') };
const NO_REFUNDS = 'Nothing was refunded in this period with these filters.';

export const REFUND_REPORTS = [
  { name: 'bulk-refunds', title: 'Bulk refund print', icon: Printer, element: <BulkRefunds /> },
  { name: 'daily-sales-refunds', title: 'Daily sales and refunds', icon: TrendingDown, numbered: true, filters: (choose) => [needsInvoiceType, { name: 'invoiceNumber', label: 'Invoice number', maxLength: 50 }, choose.customer(), choose.list('visitType', 'Visit type', 'visitTypes')], columns: fitted(bothSides) },
  { name: 'net-sales', title: 'Net sales', icon: Scale, numbered: true, filters: (choose) => [dateType, invoiceType, choose.customer(), ...airlineFilters(choose), currencyType], columns: netSales },
  { name: 'daily-ticket-refunds', title: 'Daily ticket refunds', icon: Ticket, empty: NO_REFUNDS, filters: ({ customer, supplier }) => [customer(), supplier(), currencyType], columns: ticketColumns },
  {
    name: 'refund-status', title: 'Refund status', icon: ListChecks, numbered: true, empty: NO_REFUNDS, filters: (choose) => [choose.customer(), ...airlineFilters(choose), refundType],
    columns: [column.date, { ...invoiceNumber, label: 'Refund no.' }, named(client), passenger, text('Category type', 'stockType'), ticket, count('Quantity'), column.remarks, text('Airline', 'airline'), sector, money('Net amount', 'net'), text('Status', 'refundType')],
  },
  {
    name: 'void-tickets', title: 'Void tickets', icon: Ban, numbered: true, empty: 'No ticket was voided in this period.', filters: ({ airline }) => [airline(), currencyType],
    columns: [day('Void date', 'date'), invoiceNumber, named(ticket), passenger, text('Airline', 'airline'), client, text('Supplier', 'supplier'), ...group('As it was sold', money('Customer', 'receivable'), money('Supplier', 'payable')), ...group('Void charge', money('Customer', 'charge'), money('Supplier', 'cost'), money('Income', 'income')), text('Reason', 'reason', { width: 30 }), text('User', 'user')],
  },
  { name: 'airline-fortnightly', title: 'Airline fortnightly', icon: CalendarRange, filters: (choose) => [dateType, ...airlineFilters(choose), choose.iataNumber(), { ...showZero, first: true }, tick('showAllocation', 'Show allocation')], columns: fortnightly('Airline') },
  { name: 'overall-fortnightly', title: 'Overall fortnightly', icon: CalendarRange, filters: ({ supplier }) => [supplier()], columns: fortnightly('Airline or vendor', true) },
  {
    name: 'bsp-reconciliation', title: 'BSP reconciliation', icon: FileCheck2, runLabel: 'Compare', empty: 'There is nothing to compare in this period.',
    filters: () => [{ name: 'file', label: 'File', type: 'file', required: true, columns: BSP_COLUMNS, maxRows: 5000, sample: 'bsp-reconciliation', hint: 'The billing of BSP for these issue dates, with the headings of the sample. The type is Sale, Refund or Void.' }],
    columns: [{ ...ticket, text: (row) => row.name ?? row.ticket, width: 24 }, text('Type', 'type'), text('Status', 'status'), day('Issue date', 'issueDate'), invoiceNumber, passenger, count('Tickets'), money('Our amount', 'ours'), money('BSP amount', 'theirs'), money('Difference', 'difference', { zero: true }), column.remarks],
  },
  {
    name: 'client-fortnight-wht', title: 'Client fortnightly withholding tax', icon: Percent, numbered: true, filters: (choose) => [invoiceType, choose.customer({ required: true }), documentType, stockType(choose), currencyType, tick('highest', 'Highest outstanding')],
    columns: [
      { label: 'Period', text: (row) => (row.bold ? row.name : `${formatDate(row.start)} to ${formatDate(row.end)}`), width: 26, className: 'whitespace-nowrap' },
      ...[['Sale', 'sale'], ['Refund', 'refund'], ['Net', 'net']].flatMap(([label, key]) => group(label, money('Fare', `${key} fare`), money('Commission', `${key} commission`), money('WHT', `${key} wht`))),
    ],
  },
  { name: 'wht-letter', title: 'Withholding tax letter', icon: Mail, printOnly: true, filters: ({ airline }) => [airline({ required: true }), currencyType], columns: [money('Amount', 'amount')] },
  { name: 'psa-pia', title: 'PIA sales and refunds (PSA)', icon: Plane, numbered: true, filters: (choose) => [...carried, dateType, ...airlineFilters(choose), currencyType], columns: pia },
  { name: 'psa-etihad', title: 'Etihad sales and refunds (PSA)', icon: Plane, numbered: true, filters: ({ supplier, airline }) => [needsInvoiceType, supplier(), airline(), currencyType], columns: etihad },
  {
    name: 'psa-etihad-summary', title: 'Etihad sales and refunds summary', icon: Undo2, signatures: agentSigns, filters: (choose) => [...airlineFilters(choose), currencyType],
    columns: (applied, data, { table }) => (table === 'form' ? [amounts[0], money('Sale', 'sale', { zero: true }), money('Refund', 'refund', { zero: true })] : amounts),
  },
  { name: 'psa-gulf', title: 'Gulf Air sales and refunds', icon: Plane, numbered: true, filters: (choose) => [dateType, needsInvoiceType, ...airlineFilters(choose), currencyType], columns: gulf },
  { name: 'psa-gulf-summary', title: 'Gulf Air sales and refunds summary', icon: Undo2, filters: ({ supplier, airline, iataNumber }) => [invoiceType, supplier(), airline(), iataNumber(), currencyType], columns: amounts },
  { name: 'psa-qatar', title: 'Qatar sales and refunds', icon: Plane, numbered: true, filters: (choose) => [dateType, needsInvoiceType, ...airlineFilters(choose), currencyType], columns: qatar },
  { name: 'psa-qatar-summary', title: 'Qatar sales and refunds summary', icon: Undo2, filters: (choose) => [dateType, ...airlineFilters(choose), currencyType], columns: amounts },
].map((report) => ({ empty: NOTHING, ...report }));

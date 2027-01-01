// The reports about sales. Each one only describes its filters and columns; the server works out the figures from the posted bookings.
import { BadgePercent, Blocks, BookOpen, BookUser, FileSpreadsheet, FileText, Percent, Printer, Search, Stamp, Ticket, TrendingUp, UsersRound } from 'lucide-react';
import { formatDate } from '@/lib/format';
import { formatAmount, rateText } from '@/lib/money';
import { BulkInvoices } from '@/pages/invoices/BulkInvoices';
import { CustomizedInvoice } from '@/pages/invoices/CustomizedInvoice';
import { column, currencyType, pick } from '@/reports/columns';
import { showZero, WithAccounts } from '@/reports/finance';
import { dateType, documentType, invoiceNumber, invoiceType, partyName, PartyReport, showSummary } from '@/reports/parties';
import { ReportPage } from '@/reports/ReportPage';
import { oneInvoiceColumns, useBranchFilter } from '@/reports/statements';

// ---------- What the sales, airline and sales officer reports share ----------
export const tick = (name, label, more) => ({ name, label, type: 'tick', ...more });
export const text = (label, key, more) => ({ label, text: (row) => row[key], ...more });
export const money = (label, key, more) => ({ label, amount: (row) => row.money?.[key], ...more });
export const maybe = (label, key, more) => money(label, key, { optional: true, ...more }); // left out while nothing is in it
export const day = (label, key) => ({ label, text: (row) => formatDate(row[key]), width: 12, className: 'whitespace-nowrap' });
export const rowNumber = { label: 'No.', text: (row) => row.no, width: 6 }; // for a report in groups, where headings and totals have no number
export const count = (label) => ({ label, text: (row) => row.count, width: 9, className: 'text-right' });
export const group = (name, ...columns) => columns.map((one) => ({ ...one, group: name }));
// On a total row this column says what the total is of.
export const named = (one) => ({ ...one, text: (row) => (row.bold ? row.name : one.text(row)), width: Math.max(one.width ?? 0, 24), className: 'min-w-32' });
export const percent = (label, part, whole, more) => ({
  label, ...more, width: 9, className: 'text-right whitespace-nowrap',
  text: ({ money: sums }) => (sums?.[whole] && sums[part] ? `${((sums[part] / sums[whole]) * 100).toFixed(2)}%` : ''),
});
// Leaves out the optional columns that have no amount in the table, such as a tax that nobody charged.
export const fitted = (make) => (applied, data, section) => {
  const { rows = [], footer = [] } = section ?? data;
  return make(applied, data, section).filter((one) => !one.optional || [...rows, ...footer].some((row) => row.money && (one.amount ?? one.text)(row)));
};
export const needsInvoiceType = { ...invoiceType, required: true, first: 'Sale', emptyLabel: undefined };
export const carried = [{ name: 'cfFrom', label: 'CF From', type: 'date' }, { name: 'cfTo', label: 'CF To', type: 'date' }];
export const stockType = (choose) => choose.list('stockType', 'Stock type', 'ticketTypes');
export const category = (choose) => choose.list('category', 'Booking category', 'categories');
const visitType = (choose) => choose.list('visitType', 'Visit type', 'visitTypes');
export const passenger = text('Pax name', 'pax', { className: 'min-w-32' });
export const ticket = text('Ticket no.', 'ticket', { className: 'whitespace-nowrap' });
export const client = text('Client', 'customer', { className: 'min-w-28' });
export const NOTHING = 'Nothing was sold in this period with these filters.';
const pair = [money('Receivable', 'receivable'), money('Payable', 'payable'), maybe('Other payable', 'otherPayable')];
export const income = (label) => [...pair, money(label, 'income')];
const numberFilter = (more) => ({ name: 'invoiceNumber', label: 'Invoice number', maxLength: 50, ...more });

// ---------- Daily sales ----------
export const SERVICES = [['Ticket', 'Ticket'], ['Hotel', 'Hotel'], ['Transport', 'Transport'], ['Visa', 'Visa'], ['Insurance', 'Insurance'], ['General', 'Other']];
const labelOf = Object.fromEntries(SERVICES);
const dailySales = fitted((applied, { services = [] }, { table }) => {
  const [customers, suppliers] = applied.invoiceType === 'Refund' ? ['Payable to customer', 'Receivable from supplier'] : ['Receivable from customer', 'Payable to supplier'];
  if (table === 'summary') return [{ label: 'Service', text: (row) => labelOf[row.name] ?? row.name, width: 24 }, money(customers, 'receivable', { zero: true }), money(suppliers, 'payable', { zero: true }), money('Gross income', 'income', { zero: true })];
  const side = (name, key) => group(name, ...services.map((service) => money(labelOf[service], `${key} ${service}`)), money('Total', key));
  return [invoiceNumber, text('Type', 'invoiceType'), day('Invoice date', 'date'), named(text('Customer', 'customer')), ...side(customers, 'receivable'), ...side(suppliers, 'payable'), maybe('Other payable', 'otherPayable'), money('Gross income', 'income'), text('Staff', 'staff'), text('Pax', 'pax')];
});

// ---------- Daily ticket sales ----------
const taxes = (data) => (data.taxes ?? []).map((name) => maybe(name, `tax ${name}`));
// Both sides add up. Customer: fare, taxes, SP, PSF/R and DOF, less discount, KB paid and CC kept, and Other. Supplier: fare, taxes, SP, PSF/P and WHT, less COM, KB allowed and CC charged, and Other.
const charges = (data) => [
  money('Fare', 'fare'), money('PSF/R', 'psf'), ...taxes(data), money('Ticket total', 'ticketTotal'), maybe('PSF/P', 'psfp'), money('WHT', 'wht'), maybe('SP', 'sp'), maybe('DOF', 'dof'), maybe('Discount', 'discount'), money('COM', 'commission'),
  maybe('KB allowed', 'kbReceived'), maybe('KB paid', 'kbPaid'), maybe('CC kept', 'ccKept'), maybe('CC charged', 'ccCharged'), maybe('Other, customer', 'otherReceivable'), maybe('Other, supplier', 'otherPart'), ...income('Saving'),
];
export const ticketColumns = fitted((applied, data, { table }) => (table === 'summary'
  ? [text('Name', 'name', { width: 28 }), count('Tickets'), ...charges(data)]
  : [column.date, invoiceNumber, named(ticket), text('Sector', 'sector'), passenger, client, ...charges(data)]));
const excel3 = fitted((applied, data) => [column.date, invoiceNumber, named(ticket), column.pnr, text('Supplier', 'supplier'), text('Airline', 'airline'), text('Sector', 'sector'), passenger, client, ...charges(data), text('IATA', 'iataNumber'), text('User', 'preparedBy')]);
const signed = (data) => ['customer', 'supplier'].flatMap((side) => group(side === 'customer' ? 'Customer' : 'Supplier', ...(data.charges?.[side] ?? []).map((name) => money(name, `${side} ${name}`)))); // Excel II has them all, also without amounts
const excel2 = fitted((applied, data, { table }) => {
  const totals = [...signed(data), money('Gross', 'ticketTotal'), money('Commission', 'commission'), money('KB', 'kbReceived'), money('Receivable', 'receivable'), money('Payable', 'payable'), maybe('Other payable', 'otherPayable'), money('Saving', 'income'), money('Income', 'margin')];
  if (table === 'summary') return [text('Code', 'code', { width: 12 }), text('Name', 'name', { width: 28 }), count('Tickets'), ...totals];
  return [
    day('Date', 'documentDate'), day('Adjustment date', 'date'), column.branch, text('Supplier code', 'supplierCode'), text('Supplier', 'supplier'), text('GDS', 'gds'), invoiceNumber, text('Airline code', 'airlineCode'), text('Airline', 'airline'), text('Class', 'flightClass'),
    { label: 'PNR group', text: (row) => (row.isFromBlock ? row.pnr : '') }, column.pnr, named(text('Ticket no.', 'ownNumber')), text('Ticket status', 'status'), text('Conjunction', 'conjunctions'), text('Payment mode', 'mode'), text('Visit type', 'visitType'), text('Tour code', 'tourCode'), text('Category', 'category'), text('International or domestic', 'stockType'),
    day('Departure date', 'departs'), text('Departure time', 'departure'), text('Sector', 'sector'), text('Passport no.', 'passport'), day('Passport expiry date', 'passportExpiry'), passenger, text('Pax type', 'paxType'), text('SPO', 'officer'), text('Client XO', 'clientXo'), text('Client code', 'customerCode'), client, text('Print name', 'printName'), text('Client category', 'customerType'), ...totals,
  ];
});
const ticketFilters = (choose) => [invoiceType, choose.customer(), choose.supplier(), visitType(choose), documentType, category(choose), choose.airline(), choose.iataNumber()];

// ---------- Daily sales tax total: the fare and the taxes of the supplier ----------
const taxColumns = (isBySupplier) => fitted(() => {
  const amount = (label, value) => ({ label, amount: ({ money: sums }) => sums && value({ costTaxes: 0, costYq: 0, costCityTaxes: 0, ...sums }) });
  const parts = isBySupplier
    ? [amount('All taxes', (sums) => sums.costTaxes), amount('Gross total', (sums) => (sums.costFare ?? 0) + sums.costTaxes), money('PSF', 'psf')]
    : [money('YQ', 'costYq'), amount('Taxes', (sums) => sums.costTaxes - sums.costYq - sums.costCityTaxes), money('Other taxes', 'costCityTaxes'), money('PSF', 'psf')];
  return [
    ...(isBySupplier ? [] : [text('Booking type', 'service')]), column.date, invoiceNumber, text('Airline', 'airlineCode'), ticket, named(passenger), text('Sector', 'sector'), count('Tickets'), money('Fare', 'costFare'), ...parts,
    money('WHT', 'wht'), percent('WHT %', 'wht', 'commission'), money('Commission', 'commission'), percent('Commission %', 'commission', 'costFare'), maybe('SP', 'costSp'), percent('SP %', 'costSp', 'costFare', { optional: true }), maybe('PSF/P', 'psfp'), maybe('DOF', 'dof'), maybe('Discount', 'discount'), maybe('KB received', 'kbReceived'), maybe('KB paid', 'kbPaid'), maybe('CC kept', 'ccKept'), maybe('CC charged', 'ccCharged'),
    maybe('Other, customer', 'soldOther'), maybe('Other, supplier', 'costOther'), ...pair, client, money('Income', 'income'), percent('Income %', 'income', 'receivable'),
  ];
});

// ---------- GST and SST ----------
const rateOf = { label: 'Rate', text: ({ rate }) => (rate === null || rate === undefined ? '' : `${rate / 100}%`), width: 9 };
const taxFilters = [{ name: 'rate', label: 'Rate', hint: 'A percentage, such as 16' }];
const empty = (label) => ({ label, text: () => '' });
const gst = (applied) => (applied.showSummary ? [named(text('Description', 'description')), rateOf, count('Quantity'), money('Value excluding sales tax', 'base'), money('Sales tax', 'tax')] : [
  text("Buyer's NTN", 'ntn'), text("Buyer's CNIC", 'cnic'), named(text("Buyer's name", 'customer')), empty("Supplier's province"), text('Document type', 'invoiceType'), { ...invoiceNumber, label: 'Document no.' }, day('Document date', 'documentDate'), { label: 'Refunded invoice no.', text: (row) => row.against?.number ?? '' }, { label: 'Refunded invoice date', text: (row) => formatDate(row.against?.date) },
  rateOf, text('Description', 'description', { width: 30 }), count('Quantity'), money('Value excluding sales tax', 'base'), money('Sales tax', 'tax'),
]);
const sst = (applied) => {
  // Rounded off on the screen only: the totals stay exact.
  const shown = (label, key) => ({ label, amount: (row) => { const amount = row.money?.[key]; return applied.roundOff && !row.bold && amount ? Math.round(amount / 100) * 100 : amount; } });
  const amounts = [...(applied.showPsf ? [money('PSF', 'psf')] : []), ...(applied.showDiscount ? [money('Discount', 'discount'), money('SP', 'sp')] : []), money('Value excluding sales tax', 'base'), shown('Sales tax', 'tax')];
  return applied.showSummary ? [named(text('Description', 'description')), rateOf, count('Quantity'), ...amounts] : [
    ...(applied.showNtn ? [text('NTN', 'ntn')] : []), text('CNIC', 'cnic'), named(text('Customer', 'customer')), passenger, text("Buyer's district", 'district'), text('Buyer type', 'buyerType'), text('Document type', 'invoiceType'), invoiceNumber, day('Document date', 'documentDate'), empty('HS code'), text('Sale type', 'service'),
    rateOf, ...amounts, empty('Sales tax withheld'),
  ];
};
const chargeField = (choose) => choose.list('chargeField', 'Charge field', 'chargeFields', { required: true });
const byBooking = pick('date', 'branch', 'number', 'pnr', 'ticket', 'description', 'debit', 'credit', 'balance');

function SaleInvoiceQuery() {
  const branch = useBranchFilter();
  return <ReportPage title="Sale invoice query" path="/reports/sale-invoice-query" dated={false} filters={[numberFilter({ required: true }), branch]} columns={oneInvoiceColumns} empty="None." />;
}
const GeneralLedgerByBooking = () => (
  <WithAccounts title="General ledger by booking">
    {({ account }) => <ReportPage title="General ledger by booking" path="/reports/general-ledger-by-booking" size={100} filters={[account({ required: true })]} columns={byBooking} empty="Nothing was posted to this account in this period." />}
  </WithAccounts>
);

// ---------- The list, for the menu and the routes. An entry with an `element` is a page of its own ----------
const EVERY_SERVICE = SERVICES.map(([service, label]) => tick(`with${service}`, label, { group: 'Services', first: true }));
export const SALES_REPORTS = [
  { name: 'sale-invoice-query', title: 'Sale invoice query', icon: Search, element: <SaleInvoiceQuery /> },
  { name: 'customized-invoice', title: 'Customized invoice', icon: FileText, element: <CustomizedInvoice /> },
  { name: 'bulk-invoices', title: 'Bulk invoice print', icon: Printer, element: <BulkInvoices /> },
  { name: 'daily-sales', title: 'Daily sales', icon: TrendingUp, columns: dailySales, filters: (choose) => [needsInvoiceType, numberFilter(), choose.customer(), visitType(choose), choose.list('staff', 'Staff', 'staff'), currencyType, showZero, ...EVERY_SERVICE] },
  {
    name: 'daily-sales-ii', title: 'Daily sales II', icon: TrendingUp, filters: ({ customer, supplier }) => [invoiceType, customer(), supplier(), currencyType],
    columns: fitted(() => [column.date, invoiceNumber, ticket, named(passenger), text('Booking category', 'category'), text('Document type', 'documentType'), count('Quantity'), text('Customer', 'customer'), text('Payment mode', 'mode'), money('Receivable', 'receivable'), money('Payable', 'payable'), text('Supplier', 'supplier'), maybe('CC kept', 'ccKept'), maybe('CC charged', 'ccCharged'), maybe('Other payable', 'otherPayable'), money('Income', 'income'), text('IATA no.', 'iataNumber')]),
  },
  {
    name: 'daily-sales-by-customer', title: 'Daily sales by customer', icon: BookUser, filters: ({ customer }) => [needsInvoiceType, customer()],
    columns: [day('Invoice date', 'date'), invoiceNumber, named(text('Customer', 'customer')), column.pnr, text('Pax', 'pax'), { label: 'Rate', text: (row) => (row.bold ? '' : rateText(row.rate)), width: 10 }, { label: 'Amount', text: (row) => (row.bold ? '' : `${row.currency} ${formatAmount(row.amount, 0, row.precision)}`), className: 'text-right whitespace-nowrap' }, money('Company amount', 'receivable')],
  },
  { name: 'daily-ticket-sales', title: 'Daily ticket sales', icon: Ticket, columns: ticketColumns, filters: ({ customer, supplier }) => [customer(), supplier(), currencyType] },
  { name: 'daily-ticket-sales-excel', title: 'Daily ticket sales, Excel', icon: FileSpreadsheet, excelOnly: true, columns: ticketColumns, filters: (choose) => [numberFilter(), ...ticketFilters(choose)] },
  { name: 'daily-ticket-sales-excel-2', title: 'Daily ticket sales, Excel II', icon: FileSpreadsheet, excelOnly: true, columns: excel2, filters: (choose) => [choose.customer(), choose.supplier(), visitType(choose), category(choose), choose.airline()] },
  { name: 'daily-ticket-sales-excel-3', title: 'Daily ticket sales, Excel III', icon: FileSpreadsheet, excelOnly: true, columns: excel3, filters: ticketFilters },
  { name: 'daily-sales-tax', title: 'Daily sales tax total', icon: Percent, columns: taxColumns(false), filters: ({ customer, airline }) => [...carried, needsInvoiceType, customer(), documentType, airline(), currencyType] },
  { name: 'daily-sales-tax-by-supplier', title: 'Daily sales tax total by supplier', icon: Percent, columns: taxColumns(true), filters: (choose) => [...carried, needsInvoiceType, choose.officer(), choose.customer(), choose.supplier(), documentType, stockType(choose), choose.airline(), currencyType] },
  { name: 'sales-tax-gst', title: 'Sales tax, GST', icon: BadgePercent, numbered: true, columns: gst, filters: () => [invoiceType, ...taxFilters, currencyType, showZero, showSummary] },
  {
    name: 'sales-tax-sst', title: 'Sales tax, SST', icon: BadgePercent, numbered: true, columns: sst,
    filters: (choose) => [invoiceType, documentType, stockType(choose), ...taxFilters, choose.iataNumber(), currencyType, showZero, showSummary, tick('showPsf', 'Show PSF'), tick('showNtn', 'Show NTN', { first: true }), tick('showDiscount', 'Show discount/SP'), tick('roundOff', 'Round off SST')],
  },
  {
    name: 'customer-tax-collection', title: 'Customer tax collection', icon: Percent, numbered: true,
    filters: (choose) => [chargeField(choose), choose.customer({ required: true }), choose.list('cityTax', 'City or airline tax', 'cityTaxes'), currencyType, tick('showPnr', 'Show PNR'), tick('showFare', 'Show fare', { first: true })],
    columns: (applied, { chargeName, cityTaxName }) => [invoiceNumber, ...(applied.showPnr ? [column.pnr] : []), ticket, named(passenger), ...(applied.showFare ? [money('Fare', 'fare')] : []), money(chargeName ?? 'Charge', 'charge'), ...(cityTaxName ? [money(cityTaxName, 'cityTax')] : []), text('NIC', 'cnic'), column.remarks],
  },
  {
    name: 'airline-tax-collection', title: 'Airline tax collection', icon: Percent, numbered: true, filters: (choose) => [chargeField(choose), invoiceType, choose.supplier(), documentType, stockType(choose), category(choose), choose.airline(), currencyType],
    columns: [invoiceNumber, ticket, named(passenger), money('Fare', 'fare'), money('Customer amount', 'customer'), money('Supplier amount', 'supplier'), text('NIC', 'cnic'), column.remarks],
  },
  { name: 'ledger-by-passenger', title: 'Ledger by passenger', icon: BookOpen, filters: ({ customer }) => [dateType, customer({ required: true })], columns: pick('date', 'number', 'ticket', 'description', 'debit', 'credit', 'balance') },
  { name: 'general-ledger-by-booking', title: 'General ledger by booking', icon: BookOpen, element: <GeneralLedgerByBooking /> },
  {
    name: 'customer-performance', title: 'Customer performance', icon: UsersRound, filters: (choose) => [choose.customer(), choose.customerType(), stockType(choose), currencyType, showZero, tick('onlyZero', 'Only zero'), tick('sortByEarning', 'Sort by net earning')],
    columns: [partyName('Customer name'), ...group('Sales', ...SERVICES.filter(([service]) => service !== 'General').map(([service, label]) => money(label, `receivable ${service}`)), money('Other service', 'receivable General'), money('Total', 'receivable')), money('Net earning', 'income')],
  },
  {
    name: 'customer-performance-by-category', title: 'Customer performance by category', icon: UsersRound, filters: ({ customer, customerType }) => [customer(), customerType(), showZero],
    columns: [
      text('Customer code', 'code'), partyName('Customer name'), money('Net fare', 'fare'),
      ...group('Sale', money('Void', 'void'), money('Commission', 'commission'), money('Discount', 'discount'), money('Service charges', 'psf'), money('KB', 'kb'), money('Other income', 'other'), money('Net', 'income')),
      ...group('Refund', money('Commission', 'refundCommission'), money('Discount', 'refundDiscount'), money('Service charges', 'refundPsf'), money('KB', 'refundKb'), money('Other income', 'refundOther'), money('Refund charges', 'refundCharges'), money('Net', 'refundIncome')),
      money('Net earning', 'income'),
    ],
  },
  {
    name: 'master-productivity', title: 'Master productivity', icon: Blocks, filters: ({ customer, supplier }) => [customer(), supplier(), { name: 'product', label: 'Product', type: 'select', emptyLabel: 'All products', options: SERVICES.map(([value, label]) => ({ value, label: value === 'General' ? 'Other service' : label })) }],
    columns: fitted(() => [
      day('Invoice date', 'documentDate'), invoiceNumber, text('Company', 'company'), text('Branch', 'branch'), empty('Cost centre'), text('Sales', 'staff'), text('SPO', 'officer'), empty('Working shift'), { label: 'Product', text: ({ service }) => (service === 'General' ? 'Other service' : service) }, passenger, text('Sector', 'sectorType'),
      text('Category', 'category'), text('Customer', 'customer'), named(text('Print name', 'printName')), { label: 'Pax qty', text: (row) => row.paxCount, width: 8, className: 'text-right' }, text('Ticket or document no.', 'ticketNumber', { className: 'whitespace-nowrap' }), { label: 'AL', text: (row) => (row.service === 'Ticket' ? row.airlineCode : ''), width: 8 }, text('Supplier', 'supplier'),
      ...[['Gross sales', 'gross'], ['Total refund', 'refund'], ['Net sales', 'net']].flatMap(([label, key]) => group(label, money('Receivable', `${key} receivable`), money('Payable', `${key} payable`), ...(key === 'net' ? [maybe('Other payable', 'otherPayable')] : []), money('Income', `${key} income`))),
    ]),
  },
  {
    name: 'visa-daily-sales', title: 'Proposed visa daily sales', icon: Stamp, numbered: true, signatures: ['Received by', 'Prepared by', 'Director'],
    filters: (choose) => [{ name: 'submittedFrom', label: 'Submission from', type: 'date' }, { name: 'submittedTo', label: 'Submission to', type: 'date' }, choose.list('visaType', 'Visa type', 'visaTypes'), currencyType],
    columns: fitted(() => [
      day('Receipt date', 'documentDate'), day('Submission date', 'submitted'), invoiceNumber, named(text('Self or agent', 'customer')), text('Applicant name', 'pax', { className: 'min-w-32' }), text('Passport no.', 'passport'), text('Visa type', 'visaType'),
      money('Visa fee', 'fee'), money('Commission', 'commission'), maybe('Other payable', 'otherPayable'), money('CC charges', 'cc', { zero: true }), money('Total sale', 'total'), text('Contact no.', 'contact'), text('Email', 'email'),
    ]),
  },
].map((report) => ({ empty: NOTHING, ...report }));

export const ReceivablesPayables = () => (
  <PartyReport
    title="Receivables and payables"
    name="receivables-payables"
    filters={({ customer, supplier, customerType, airline, iataNumber }) => [dateType, invoiceType, customer(), supplier(), customerType(), documentType, airline(), iataNumber(), currencyType, showSummary]}
    columns={(applied) => {
      const amounts = [money('Sale amount', 'receivable'), { label: 'Cost amount', amount: ({ money: sums }) => sums && (sums.payable ?? 0) + (sums.otherPayable ?? 0) }, money('Saving', 'income')];
      if (applied.showSummary) return [named(text('Customer', 'customer')), count('Bookings'), ...amounts];
      return [invoiceNumber, text('Booking no.', 'ticket'), text('Booking category', 'category'), named(text('Customer', 'customer')), text('Payment mode', 'mode'), text('Supplier', 'supplier'), text('Airline', 'airline'), text('IATA no.', 'iataNumber'), ...amounts];
    }}
    empty="No invoices in these dates. Opening balances are in the Customer balance report."
  />
);

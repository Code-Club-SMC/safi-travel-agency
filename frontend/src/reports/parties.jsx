// The customer and supplier reports. Each one only describes its filters and columns; the server works out the figures.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { LoadError, Loading, Page } from '@/components/Page';
import { asOptions } from '@/hooks/useLists';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { rateText } from '@/lib/money';
import { choices, column, currencyType, includeOpening, partyAddress, pick } from '@/reports/columns';
import { ReportPage } from '@/reports/ReportPage';

export const documentType = { name: 'documentType', label: 'Document type', type: 'select', emptyLabel: 'All', options: choices('Manual', 'Auto', 'E-Ticket', 'BSP', 'BSP E-Ticket', 'BSP D', 'IA') };
export const invoiceType = { name: 'invoiceType', label: 'Invoice type', type: 'select', emptyLabel: 'All', options: choices('Sale', 'Refund') };
export const showSummary = { name: 'showSummary', label: 'Show summary', type: 'tick' };
export const dateType = { name: 'dateType', label: 'Date type', type: 'select', required: true, first: 'Adjustment date', options: choices('Invoice date', 'Adjustment date') };

// One report about customers, suppliers or sales, with the filters that choose one of them.
export const PartyReport = ({ title, name, filters, ...report }) => (
  <WithParties title={title}>{(choose) => <ReportPage title={title} path={`/reports/${name}`} size={100} {...report} filters={filters(choose)} />}</WithParties>
);

export const usePartyOptions = () => useQuery({ queryKey: ['party-options'], queryFn: () => api('/reports/party-options') });
// Waits for the customers and suppliers, and passes the filters that choose one.
export function WithParties({ title, children }) {
  const { data, error, refetch } = usePartyOptions();
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title={title}><Loading /></Page>;
  const filter = (name, label, list, all) => (more) => ({ name, label, type: 'account', accounts: asOptions(list), placeholder: 'Choose from the list', searchLabel: 'Search the list', searchHint: 'Type to search', noMatch: 'Nothing matches. Check the spelling.', emptyLabel: more?.required ? undefined : all, ...more });
  return children({
    customer: filter('customer', 'Customer', data.customers, 'All customers'),
    supplier: filter('supplier', 'Supplier', data.suppliers, 'All suppliers'),
    customerType: filter('customerType', 'Customer type', data.customerTypes, 'All types'),
    airline: filter('airline', 'Airline', data.vendors.filter((vendor) => vendor.service === 'Ticket'), 'All airlines'),
    officer: filter('officer', 'SPO', data.officers, 'All sales officers'),
    money: filter('account', 'Account', [...data.moneyAccounts, ...data.customers.map((customer) => ({ ...customer, _id: customer.account }))], 'All accounts'),
    vendor: (name, label, service) => filter(name, label, data.vendors.filter((vendor) => vendor.service === service), 'All')(),
    list: (name, label, key, more) => filter(name, label, data[key], 'All')(more),
    iataNumber: filter('iataNumber', 'IATA number', data.iataNumbers, 'All IATA numbers'),
  });
}

export const partyName = (label) => ({ label, text: (row) => row.name, width: 34, className: 'min-w-40', view: (row) => <Link to={partyAddress(row.party)} className="text-primary underline-offset-4 hover:underline">{row.name}</Link> });
const listColumns = (label) => [
  { label: 'No.', text: (row) => row.no, width: 6 },
  { label: 'Code', text: (row) => row.code, width: 14 },
  partyName(label),
  { label: 'Address', text: (row) => row.address, width: 40, className: 'min-w-40' },
  { label: 'Phone', text: (row) => row.phone },
  { label: 'Contact person', text: (row) => row.contact, width: 34, className: 'min-w-40' },
];
export const CustomerList = () => (
  <WithParties title="Customer list">
    {({ customerType }) => <ReportPage title="Customer list" path="/reports/customer-list" dated={false} size={100} filters={[customerType()]} columns={listColumns('Customer name')} empty="There are no customers with this type yet." />}
  </WithParties>
);
export const SupplierList = () => <ReportPage title="Supplier list" path="/reports/supplier-list" dated={false} size={100} filters={[]} columns={listColumns('Supplier name')} empty="There are no suppliers yet." />;

export const CustomerBalance = () => (
  <WithParties title="Customer balance">
    {({ customer, customerType }) => (
      <ReportPage
        title="Customer balance"
        path="/reports/customer-balance"
        size={100}
        filters={[customer(), customerType(), currencyType]}
        columns={[
          partyName('Customer'),
          { label: 'Opening balance', amount: (row) => row.opening, balance: true },
          { label: 'Net sale', amount: (row) => row.netSale },
          { label: 'Receipts', amount: (row) => row.receipts },
          { label: 'Adjustment', amount: (row) => row.adjustment },
          { label: 'Balance', amount: (row) => row.balance, balance: true },
          { label: 'Credit line', amount: (row) => row.creditLimit, zero: true },
          { label: 'Net balance', amount: (row) => row.netBalance, balance: true },
        ]}
        empty="No customer has a balance or a posting in this period."
      />
    )}
  </WithParties>
);

export const CustomerGeneralLedger = () => (
  <WithParties title="Customer general ledger">
    {({ customer }) => (
      <ReportPage
        title="Customer general ledger"
        path="/reports/customer-general-ledger"
        size={100}
        filters={[customer({ label: 'Account', required: true }), includeOpening, showSummary]}
        columns={pick('date', 'number', 'cheque', 'description', 'remarks', 'debit', 'credit', 'balance')}
        empty="Nothing was posted to this customer in this period."
      />
    )}
  </WithParties>
);

// ---------- Reports with a table for each kind of document ----------
const rate = { label: 'Exchange rate', text: (row) => (row.isTotal ? '' : rateText(row.rate)), width: 12 };
export const invoiceNumber = { ...column.number, label: 'Invoice no.' };
export const voucherNumber = { ...column.number, label: 'Voucher no.' };
const passenger = { label: 'Passenger', text: (row) => row.passenger };
export const summaryLabel = { label: 'Summary', text: (row) => row.label, width: 44, className: 'min-w-56' };

export function CustomerMultiCurrency() {
  const columns = (applied, { currency, precision }, { table, rows }) => {
    const number = { label: 'No.', width: 6, text: (row) => (row.isTotal ? '' : rows.indexOf(row) + 1) };
    const foreign = (label, key) => ({ label, amount: (row) => row[key], precision, group: `In ${currency}` });
    const local = (label, key) => ({ label, amount: (row) => row[key], group: 'Local' });
    if (table === 'summary') return [summaryLabel, { label: 'Local', amount: (row) => row.amount, zero: true }, { label: `In ${currency}`, amount: (row) => row.foreign, precision, zero: true }];
    if (table === 'bookings') return [number, column.date, invoiceNumber, column.type, passenger, { label: 'Booking currency', text: (row) => (row.isTotal ? '' : row.currency), width: 10 }, rate, { label: 'Local amount', amount: (row) => row.amount }, { label: 'Foreign amount', amount: (row) => row.foreign, precision }];
    return [number, column.date, voucherNumber, column.description, rate, local('Debit', 'debit'), local('Credit', 'credit'), foreign('Debit', 'foreignDebit'), foreign('Credit', 'foreignCredit')];
  };
  return (
    <WithParties title="Customer multi-currency">
      {({ customer }) => <ReportPage title="Customer multi-currency" path="/reports/customer-multi-currency" filters={[customer({ required: true }), includeOpening]} columns={columns} empty="Nothing to show." />}
    </WithParties>
  );
}

export function CustomerSupplierStatement() {
  const columns = (applied, data, { table }) => {
    if (table === 'summary') return [summaryLabel, { label: 'Amount', amount: (row) => row.amount, zero: true }];
    const party = { label: 'Customer or supplier', text: (row) => row.party };
    const remarks = applied.showRemarks ? [column.remarks] : [];
    const documentDate = applied.dateType === 'Invoice date' ? [{ ...column.date, label: 'Adjustment date', text: (row) => (row.isTotal ? '' : formatDate(row.adjustmentDate)) }] : [];
    if (table === 'vouchers') return [column.date, ...documentDate, voucherNumber, party, column.cheque, column.description, ...remarks, column.debit, column.credit];
    return [
      column.date, ...documentDate, invoiceNumber, column.type, party, passenger, column.description,
      ...(applied.showFlightClass ? [{ label: 'Flight class', text: (row) => row.flightClass }] : []),
      ...(applied.showPnr ? [column.pnr] : []),
      ...remarks,
      { label: 'Amount', amount: (row) => row.amount },
    ];
  };
  return (
    <WithParties title="Customer and supplier account statement">
      {({ customer, supplier }) => (
        <ReportPage
          title="Customer and supplier account statement"
          path="/reports/customer-supplier-statement"
          filters={[
            dateType, customer({ required: true }), supplier({ required: true }),
            { name: 'sort', label: 'Sort order', type: 'select', first: 'Ascending', options: choices('Ascending', 'Descending') }, currencyType,
            { name: 'showFlightClass', label: 'Show flight class', type: 'tick' }, { name: 'showPnr', label: 'Show PNR', type: 'tick' }, { name: 'showRemarks', label: 'Show remarks', type: 'tick' }, includeOpening,
          ]}
          columns={columns}
          empty="Nothing to show."
        />
      )}
    </WithParties>
  );
}

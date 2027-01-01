// The reports about sales officers (SPO). Balances go by the officer of the customer, sales and commission by the officer of the invoice.
import { BadgePercent, CalendarClock, ListTree, Scale, TrendingUp, UserStar } from 'lucide-react';
import { column, currencyType, includeOpening } from '@/reports/columns';
import { showZero } from '@/reports/finance';
import { dateType, invoiceNumber, partyName } from '@/reports/parties';
import { carried, category, client, day, fitted, group, maybe, money, named, needsInvoiceType, NOTHING, passenger, percent, rowNumber, text, ticket } from '@/reports/sales';
import { detailColumns, invoiceColumns } from '@/reports/statements';

const officerName = text('SPO', 'officer', { className: 'min-w-28' });
const customer = text('Customer', 'customer', { className: 'min-w-28' });
const plain = (label, key) => ({ label, amount: (row) => row[key] });
const noBalance = 'No customer has a balance or a posting in this period.';
const OFFICER_SERVICES = [['Ticket', 'ticket'], ['Hotel', 'hotel'], ['Transport', 'transport'], ['Visa', 'visa'], ['Other', 'other']];
export const OFFICER_REPORTS = [
  {
    name: 'spo-invoice-ageing', title: 'SPO invoice ageing', icon: CalendarClock, empty: 'Nothing is open on this date.', filters: (choose) => [choose.officer({ required: true }), choose.customer()],
    columns: (...answer) => { const columns = invoiceColumns(false)(...answer); return [...columns.slice(0, 2), customer, ...columns.slice(2)]; },
  },
  { name: 'spo-position-detail', title: 'SPO position detail', icon: ListTree, empty: noBalance, filters: ({ officer }) => [officer()], columns: detailColumns },
  {
    name: 'spo-performance', title: 'SPO performance', icon: UserStar, filters: ({ officer }) => [officer(), currencyType],
    columns: [text('Client code', 'code'), named(text('Client title', 'name')), ...[['Ticket', 'ticket'], ['Other items', 'item']].flatMap(([label, key]) => group(label, money('Receivable', `${key}Sale`), money('Payable', `${key}Cost`), money('Refund, customer', `${key}RefundSale`), money('Refund, supplier', `${key}RefundCost`), money('Net', `${key}Net`))), money('Net earning', 'income')],
  },
  {
    name: 'spo-commission', title: 'SPO commission', icon: BadgePercent, filters: ({ officer }) => [officer()],
    columns: [rowNumber, column.date, named(text('Customer name', 'customer')), invoiceNumber, { label: 'Type', text: (row) => row.ticket || row.service }, passenger, money('Commission', 'spoCommission'), money('Discount', 'discount'), money('Net amount', 'spoCommission')],
  },
  {
    name: 'customer-position-by-spo', title: 'Customer position by SPO', icon: Scale, empty: noBalance, filters: ({ officer }) => [dateType, officer(), currencyType, includeOpening, showZero],
    columns: (applied) => [
      text('Customer code', 'code'), partyName('Customer name'), ...group('Opening', plain('Debit', 'openingDebit'), plain('Credit', 'openingCredit')), ...group('Activity', plain('Debit', 'activityDebit'), plain('Credit', 'activityCredit')),
      ...(applied.dateType === 'Invoice date' ? [{ label: 'Dated differently', amount: (row) => row.different, balance: true }] : []), ...group('Closing', plain('Debit', 'closingDebit'), plain('Credit', 'closingCredit')), text('Contact', 'phone'),
    ],
  },
  {
    name: 'daily-sales-by-spo-ii', title: 'Daily sales by SPO II', icon: TrendingUp, filters: (choose) => [...carried, needsInvoiceType, choose.officer(), choose.customer(), choose.supplier(), choose.airline(), currencyType],
    columns: fitted(() => {
      const side = (label, key, total) => group(label, ...OFFICER_SERVICES.map(([name, part]) => money(name, `${part} ${key}`)), money('Total', total));
      return [
        column.date, invoiceNumber, officerName, text('Airline', 'airline'), column.pnr, ticket, text('Sector', 'sector'), named(passenger), client, text('Supplier', 'supplier'),
        ...side('Receivable', 'sale', 'receivable'), ...side('Payable', 'cost', 'payable'), maybe('Other payable', 'otherPayable'), money('SPO commission', 'spoCommission'), money('Income', 'income'), percent('Income %', 'income', 'receivable'),
      ];
    }),
  },
  {
    name: 'daily-sales-by-spo-iii', title: 'Daily sales by SPO III', icon: TrendingUp, filters: (choose) => [choose.officer(), choose.customer(), category(choose), currencyType],
    columns: fitted(() => [
      text('Ticket agent', 'preparedBy'), day('Date of issue', 'issueDate'), invoiceNumber, named(passenger), column.pnr, text('Sector', 'sector'), money('Fare', 'fare'), percent('%', 'commission', 'costFare'), money('Commission', 'commission'), money('T-fee', 'psf'), money('Additional income', 'additional'), maybe('KB received', 'kb'), money('CC kept', 'cc'), { label: 'OKTB', text: () => '' }, money('Other', 'other'),
      money('Gross sale', 'receivable'), text('Client name', 'customer'), column.remarks,
    ]),
  },
].map((report) => ({ empty: NOTHING, ...report }));

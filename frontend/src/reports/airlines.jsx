// The reports about airlines. They go by the issue date of a ticket and show what it cost us; the server works out the figures.
import { Armchair, FolderTree, Hash, Plane, PlaneTakeoff, Route } from 'lucide-react';
import { column, currencyType } from '@/reports/columns';
import { documentType, invoiceNumber } from '@/reports/parties';
import { category, count, day, fitted, maybe, money, named, needsInvoiceType, NOTHING, passenger, rowNumber, stockType, text, tick, ticket } from '@/reports/sales';

const sector = named(text('Sector', 'sector'));
export const AIRLINE_REPORTS = [
  { name: 'airline-sectors', title: 'Airline sector-wise', icon: Route, filters: ({ supplier, airline }) => [needsInvoiceType, supplier(), airline(), currencyType], columns: [sector, count('Tickets sold'), money('Fare', 'costFare'), money('Taxes', 'costTaxes'), { label: 'Commission, WHT and other', amount: ({ money: sums }) => sums && (sums.payable ?? 0) - (sums.costFare ?? 0) - (sums.costTaxes ?? 0) }, money('Net', 'payable')] },
  {
    name: 'airline-sector-summary', title: 'Airline sector summary', icon: FolderTree, filters: (choose) => [needsInvoiceType, choose.customer(), choose.supplier(), { ...documentType, required: true, emptyLabel: undefined }, choose.list('stockType', 'Stock type', 'ticketTypes', { required: true }), choose.airline({ required: true }), currencyType],
    columns: [sector, count('Tickets'), money('Fare', 'costFare'), money('Taxes', 'costTaxes'), money('Net', 'payable')],
  },
  { name: 'airline-sales-summary', title: 'Airline sales summary', icon: Plane, filters: ({ supplier }) => [supplier(), documentType, currencyType], columns: [named(text('Supplier', 'name')), money('Fare', 'fare'), money('KB', 'kb'), money('Commission', 'commission'), money('WHT, PSF and other', 'other'), money('Net', 'net'), money('Taxes', 'taxes'), money('Net and taxes', 'payable')] },
  { name: 'pnrs-by-airline', title: 'PNRs by airline', icon: Hash, filters: (choose) => [needsInvoiceType, choose.supplier({ required: true }), documentType, stockType(choose), choose.airline()], columns: [rowNumber, ticket, named(passenger), column.pnr, text('Sector', 'sector'), money('Fare', 'fare'), money('Taxes', 'taxes'), money('Total', 'total')] },
  {
    name: 'pnr-wise', title: 'PNR-wise', icon: PlaneTakeoff, filters: (choose) => [category(choose), choose.airline(), currencyType, tick('onlyPnr', 'Show only PNR booking')],
    columns: fitted(() => [
      day('Date', 'issueDate'), invoiceNumber, column.pnr, ticket, named(passenger), text('Sector', 'sector'), { label: 'Ticket price', amount: ({ money: sums }) => sums && (sums.costFare ?? 0) + (sums.costTaxes ?? 0) }, money('Commission', 'commission'), money('WHT', 'wht'),
      maybe('SP', 'costSp'), maybe('PSF/P', 'psfp'), maybe('KB', 'kbReceived'), maybe('CC charged', 'ccCharged'), maybe('Other', 'costOther'), money('Net', 'payable'),
    ]),
  },
  { name: 'tickets-by-class', title: 'Tickets by class', icon: Armchair, numbered: true, filters: (choose) => [needsInvoiceType, choose.supplier(), documentType, stockType(choose), choose.list('flightClass', 'Flight class', 'flightClasses', { required: true }), choose.airline({ required: true }), currencyType], columns: [text('Ticket type', 'stockType'), named(ticket), text('Flight class', 'flightClass'), text('Sector', 'sector'), money('Net', 'payable')] },
].map((report) => ({ empty: NOTHING, ...report }));

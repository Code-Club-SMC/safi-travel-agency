// What each print-out of a sale invoice says. A paper has the client's money only: what the supplier charges and what we earn never leave the office.
// The pages draw it with InvoicePaper, and the same columns and rows make the Excel and PDF files.
import { formatDate, today } from '@/lib/format';
import { sectorText } from '@/lib/invoices';
import { amountInWords, formatAmount } from '@/lib/money';
import { describeService, paxNames, paxOf } from '@/lib/serviceForms';

const SERVICE_TOTALS = { Ticket: 'Ticket total', Hotel: 'Hotel total', Transport: 'Transports total', Visa: 'Visa total', Insurance: 'Insurances total', General: 'Other total' };
const isNamed = (charge, name) => charge.name.toUpperCase() === name;
const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

// A tax is a city tax, or a charge that is added on both sides and has no part of its own, except SP. The reports on the server use the same rule.
const isTax = (charge, charges) => Boolean(charge.tax) || (!charge.role && charge.effect === 'adds' && !isNamed(charge, 'SP') && charges.some((other) => other.side === 'supplier' && other.field === charge.field && other.effect === 'adds'));

// One line for each booking. `amountOf(wanted)` adds up the customer's charges that `wanted` accepts, less those that take away.
function rowsOf(invoice, passengers) {
  const chosen = passengers && invoice.passengers.filter((pax) => passengers.includes(pax._id));
  return invoice.bookings.filter((booking) => !chosen || paxOf(booking, chosen).length).map((booking) => {
    const isTicket = booking.service === 'Ticket';
    const own = booking.charges.filter((charge) => charge.side === 'customer' && charge.isParty && charge.amount);
    const [first] = booking.routes;
    return {
      _id: booking._id, service: booking.service, own, name: paxNames(booking, invoice.passengers), airline: isTicket ? booking.vendor.characterCode || booking.vendor.name : '', sector: `${booking.isVoid ? 'Void charge, ' : ''}${isTicket ? sectorText(booking) : describeService(booking)}`, number: [booking.number, ...booking.conjunctions.map((one) => one.number)].filter(Boolean).join(', '), pnr: booking.pnr, xo: booking.xo,
      flight: booking.routes.map((route) => `${route.airline}${route.flight}`).filter(Boolean).join(', '), flightClass: first?.flightClass?.name ?? '', departs: formatDate(first?.date ?? booking.checkIn), arrives: formatDate(booking.routes.at(-1)?.date ?? booking.checkOut), departure: first?.departure ?? '', arrival: booking.routes.at(-1)?.arrival ?? '',
      net: booking.totals.customer.net,
      amountOf: (wanted) => sum(own.filter((charge) => wanted(charge, booking.charges)), (charge) => (charge.effect === 'adds' ? charge.amount : -charge.amount)),
    };
  });
}

// `show` is { psf, sp } of the gross invoices. `passengers` are the ids to print, and `billTo` replaces the details of the client: both are for a customized invoice.
export function paperOf(layout, invoice, { precision, currency, show = {}, passengers, billTo }) {
  const rows = rowsOf(invoice, passengers);
  const hasServices = rows.some((row) => row.service !== 'Ticket');
  const { customer } = invoice;
  const client = billTo ?? { name: invoice.printName || customer.name, address: [customer.address1, customer.address2].filter(Boolean).join(', '), phone: customer.phone1, fax: customer.fax };
  const [contact] = customer.contacts ?? [];
  const isGross = layout === 'gross' || layout === 'gross-f';
  const text = (label, key, width) => ({ label, text: (row) => row[key], width });
  const amount = (label, value) => ({ label, amount: value, zero: true, precision });
  const chosen = (wanted) => (row) => (row.bold ? sum(rows, (one) => one.amountOf(wanted)) : row.amountOf(wanted));
  const net = (label) => amount(label, (row) => (row.bold ? total : row.net));
  const total = sum(rows, (row) => row.net);
  const [passenger, airline, sector, ticket] = [text('Passenger name', 'name', 26), text('Airline', 'airline', 10), text(hasServices ? 'Sector or service' : 'Sector', 'sector'), { ...text(hasServices ? 'Ticket or booking no.' : 'Ticket no.', 'number', 20), className: 'min-w-36' }];
  const flight = [text('Flight', 'flight', 12), text('Class', 'flightClass', 8), text('Departure date', 'departs', 14)];

  const { isRefund, against } = invoice;
  const document = isRefund
    ? { 'Refund number': invoice.number, 'Refund date': formatDate(invoice.date), 'Invoice number': against.number, 'Invoice date': formatDate(against.date) }
    : { 'Invoice number': invoice.number, 'Invoice date': formatDate(invoice.date) };
  const xos = { 'Client XO': invoice.clientXo, 'Our XO': [...new Set(rows.map((row) => row.xo).filter(Boolean))].join(', ') };
  const address = { Client: client.name, Address: client.address };
  const reference = invoice.quotation?.number ?? '';
  const isFare = (charge) => charge.role === 'main' && !charge.tax;

  const grossParts = [['Fare', isFare], ['Taxes', isTax], ...(show.psf ? [['PSF', (charge) => isNamed(charge, 'PSF')]] : []), ...(show.sp ? [['SP', (charge) => isNamed(charge, 'SP')]] : [])];
  const other = (parts) => (charge, charges) => !parts.some(([, wanted]) => wanted(charge, charges));
  // What is hidden or has no column of its own is in Other, so that every line still adds up.
  const withOther = (parts) => (rows.some((row) => row.own.some((charge) => other(parts)(charge, invoice.bookings.find((one) => one._id === row._id).charges))) ? [...parts, ['Other', other(parts)]] : parts);
  const named = (...names) => names.map((name) => [name, (charge) => !isFare(charge) && isNamed(charge, name)]);
  const fParts = [['Fare', isFare], ...named('APT', 'CVT', 'PSF')];
  const taxParts = named('SST', 'PST');
  const amountsOf = (parts) => parts.map(([label, wanted]) => amount(label, chosen(wanted)));
  const byService = Object.entries(SERVICE_TOTALS).map(([service, label]) => [label, sum(rows.filter((row) => row.service === service), (row) => row.net)]);
  const soldServices = Object.entries(SERVICE_TOTALS).filter(([service]) => rows.some((row) => row.service === service)).map(([service, label]) => [label, sum(rows.filter((row) => row.service === service), (row) => row.net), true]);

  const layouts = {
    report: {
      client: { ...address, Phone: client.phone, NTN: customer.ntn }, document: { 'Print date': formatDate(today()), ...document, 'Contact to': invoice.officer?.name ?? invoice.staff?.name }, files: ['Excel', 'PDF', 'Word'],
      columns: [passenger, text('Departure date', 'departs', 14), text('PNR', 'pnr', 10), ticket, sector, net('Net amount')],
      totals: [[isRefund ? 'Refund net value' : 'Invoice net value', total, true]], notes: [`This is a computer-generated ${isRefund ? 'refund' : 'invoice'} and does not require any stamp or signature.`, 'Acknowledgement'], signatures: [],
    },
    f: {
      client: { ...address, Phone: client.phone, Fax: client.fax, 'Contact person': contact?.name }, document: { ...document, ...xos, Reference: reference }, files: ['Excel', 'PDF', 'Word'], isWide: true, hasTotal: true,
      columns: [passenger, text('AL', 'airline', 6), ...flight, sector, ticket, ...amountsOf([...fParts, ['Other', other([...fParts, ...taxParts])], ...taxParts]), net('Total')],
      totals: [...byService, ['Total', total, true]],
      notes: ["Payment should be made by payee's A/C cheque within 15 days of issuance of ticket(s). If cash payment is made, an official receipt should be obtained immediately; otherwise, the company does not hold responsibility for cash.", 'Credit agreement for passage fare and/or excess baggage charge'],
      signatures: ['Prepared by', 'Checked by', 'Chief executive', 'Received by'],
    },
    net: {
      client: { ...document, 'Client name': client.name, 'Sales tax no.': customer.salesTaxNumber }, document: {},
      columns: [passenger, airline, sector, ticket, ...flight, text('Arrival date', 'arrives', 14), net('Net')], totals: [['Net total', total, true]], signatures: ['Prepared by', 'Checked by'],
    },
    summary: {
      client: { ...address, Phone: client.phone, NTN: customer.ntn, GST: customer.salesTaxNumber }, document: { ...document, ...xos, 'Your reference': reference },
      columns: [passenger, airline, sector, ticket, ...flight, net('Fare')], totals: [['Total fare', total], ...soldServices, ['Total amount', total, true]], signatures: ['Prepared by', 'Received by'],
    },
    complete: {
      client: address, document: { ...document, ...xos, Reference: reference }, columns: [passenger, airline, sector, ticket, ...flight, net('Fare')],
      totals: [...chargeTotals(rows), ['Total amount', total, true]], signatures: ['Prepared by', 'Received by'],
    },
    gross: {
      client: address, document: { 'IATA no.': invoice.iataNumber?.name, ...document, ...xos, 'Your reference': reference, 'Sales tax no.': customer.salesTaxNumber }, isWide: true,
      columns: [passenger, airline, sector, ticket, ...flight, text('Arrival date', 'arrives', 14), text('D. time', 'departure', 8), text('A. time', 'arrival', 8), ...amountsOf(withOther(grossParts)), net('Total')],
    },
    'gross-f': { client: { Client: client.name, NTN: customer.ntn }, document: { 'IATA no.': invoice.iataNumber?.name, ...document, XO: invoice.clientXo || xos['Our XO'] }, isWide: true, columns: [passenger, airline, sector, ticket, ...flight, ...amountsOf(withOther(grossParts)), net('Total')] },
  };
  const paper = { ...(isGross && { totals: [['Total', total], ...soldServices, ['Total amount', total, true]], signatures: ['Prepared by', 'Received by'], notes: [`Print date: ${formatDate(today())}`] }), ...(layouts[layout] ?? layouts.report) };
  return {
    title: isRefund ? (layout === 'complete' ? 'Credit note' : 'Refund') : invoice.type === 'Quotation' ? 'Quotation' : 'Invoice', listName: hasServices ? 'Bookings' : 'Tickets', files: ['Excel', 'PDF'], ...paper, rows, total, precision, footer: paper.hasTotal ? [{ bold: true, name: 'Total' }] : [],
    // shortcut: the words need at most two decimals, so an invoice in a currency with three (such as KWD) has none. Extend amountInWords when a customer uses one.
    words: precision <= 2 ? `${currency} ${amountInWords(total * 10 ** (2 - precision))}` : '', notes: [...paper.notes ?? [], ...(invoice.footer ? invoice.footer.split('\n') : [])].filter(Boolean),
    show: (value) => formatAmount(value, 0, precision),
  };
}
// One total for each charge of the customer, in the order of the booking form.
function chargeTotals(rows) {
  const names = [...new Set(rows.flatMap((row) => row.own.map((charge) => charge.name)))];
  return names.map((name) => [name, sum(rows, (row) => row.amountOf((charge) => charge.name === name))]);
}

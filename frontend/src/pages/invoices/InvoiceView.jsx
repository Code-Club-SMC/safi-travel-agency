import { useQuery } from '@tanstack/react-query';
import { Ban, ChevronDown, Pencil, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DataTable } from '@/components/DataTable';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { sectorText } from '@/lib/invoices';
import { formatAmount, rateText } from '@/lib/money';
import { describeService, paxNames, SERVICE_FORMS, SERVICE_NAMES, serviceFacts } from '@/lib/serviceForms';
import { InvoiceMenu, InvoiceStatus } from '@/pages/invoices/InvoiceMenu';
import { UndoVoid, VoidTicket } from '@/pages/invoices/VoidTicket';

export const LinkTo = ({ to, children }) => <Link to={to} className="text-primary underline-offset-4 hover:underline">{children}</Link>;
export const FactGrid = ({ facts, className }) => (
  <dl className={`grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-4 ${className ?? ''}`}>
    {Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
  </dl>
);

export function InvoiceView() {
  const { id } = useParams();
  const can = useCan();
  const money = useMoney();
  const { data: me } = useMe();
  const { data: ledger } = useLedger();
  const [voiding, setVoiding] = useState(null); // the ticket to void
  const [undoing, setUndoing] = useState(null); // the voided ticket to take back
  const { data: invoice, error, refetch } = useQuery({ queryKey: ['invoices', id], queryFn: () => api(`/invoices/${id}`) });
  if (error) return <Page title="Sale invoice"><LoadError error={error} retry={refetch} /></Page>;
  if (!invoice || !ledger) return <Page title="Sale invoice"><Loading /></Page>;

  const { precision = 2 } = ledger.currencies.find((item) => item.code === invoice.currency) ?? {};
  const isForeign = invoice.currency !== ledger.currency;
  const own = (amount) => `${invoice.currency} ${formatAmount(amount, 0, precision)}`;
  const mayCorrect = !invoice.locked || invoice.permission?.user === me.id;
  const names = (list, page) => list.map((one, index) => <span key={one._id}>{index > 0 && ', '}<LinkTo to={`${page}/${one._id}`}>{one.number}</LinkTo></span>);
  const facts = {
    Status: <InvoiceStatus invoice={invoice} />, 'Invoice type': invoice.type, Customer: <>{invoice.customer.name}{invoice.printName !== invoice.customer.name && <span className="block text-muted-foreground">Prints as {invoice.printName}</span>}</>, Branch: invoice.branch.name,
    'Invoice date': formatDate(invoice.date), 'Adjustment date': formatDate(invoice.adjustmentDate), 'Payment mode': invoice.mode, 'Visit type': invoice.visitType.name,
    'Invoice amount': <>{money(invoice.total)}{isForeign && <span className="block text-muted-foreground">{own(invoice.bookings.reduce((sum, one) => sum + one.totals.customer.net, 0))}</span>}</>,
    'Payable to suppliers': money(invoice.payable), 'Still due': invoice.due !== null && (isForeign ? own(invoice.due) : money(invoice.due)), SPO: invoice.officer?.name, Staff: invoice.staff?.name, 'Client XO': invoice.clientXo, 'IATA number': invoice.iataNumber?.name,
    'Money received with it': invoice.receipts.length > 0 && names(invoice.receipts, '/receipts'), 'Made from quotation': invoice.quotation && <LinkTo to={`/sale-invoices/${invoice.quotation._id}`}>{invoice.quotation.number}</LinkTo>, 'Booked as': invoice.made.length > 0 && names(invoice.made, '/sale-invoices'),
    'Refund invoices': invoice.refunds.some((one) => one.state !== 'deleted') && names(invoice.refunds.filter((one) => one.state !== 'deleted'), '/refund-invoices'),
    'Edit permission': invoice.permission && `Given by ${invoice.permission.by} for one correction`, 'Branch rate': invoice.branchRate !== 1_000_000 && rateText(invoice.branchRate), 'GOC rate': invoice.groupRate !== 1_000_000 && rateText(invoice.groupRate), 'Prepared by': invoice.preparedBy, Remarks: invoice.remarks,
  };
  const lists = Object.keys(SERVICE_NAMES).map((service) => [service, invoice.bookings.filter((one) => one.service === service)]).filter(([, list]) => list.length);
  const right = 'text-right whitespace-nowrap';
  const mayVoid = (booking) => can('ticket-voids:create') && invoice.state === 'posted' && !invoice.locked && booking.service === 'Ticket' && !booking.refundStatus;
  return (
    <Page
      title={invoice.number}
      actions={(
        <>
          {can('sale-invoices:update') && invoice.state !== 'deleted' && mayCorrect && <Button asChild><Link to={`/sale-invoices/${id}/edit`} viewTransition><Pencil /> {invoice.state === 'posted' ? 'Correct' : 'Edit'}</Link></Button>}
          {can('refund-invoices:create') && invoice.state === 'posted' && lists.length > 0 && <Button variant="outline" asChild><Link to={`/refund-invoices/add?invoice=${id}`} viewTransition><Undo2 /> Refund</Link></Button>}
          <InvoiceMenu invoice={invoice} trigger={<Button variant="outline">Actions <ChevronDown /></Button>} />
        </>
      )}
    >
      <FactGrid facts={facts} className="mb-10" />
      {!lists.length && !invoice.voided.length && <Section title="Bookings"><p className="border-y py-8 text-muted-foreground">There is no ticket or other service on this invoice yet.</p></Section>}
      {lists.map(([service, list], index) => (
        <Section key={service} title={SERVICE_FORMS[service]?.title ?? 'Tickets'} description={index ? undefined : 'Open one to see its details and every charge.'}>
          {list.map((booking) => (
            <Booking key={booking._id} booking={booking} pax={paxNames(booking, invoice.passengers)}>
              {mayVoid(booking) && <div><Button type="button" variant="outline" size="sm" onClick={() => setVoiding(booking)}><Ban /> Void this ticket</Button></div>}
            </Booking>
          ))}
        </Section>
      ))}
      {invoice.voided.length > 0 && (
        <Section title="Voided tickets" description="They count until the date of the void. Only the void charge counts after it.">
          <DataTable
            caption="Voided tickets" rows={invoice.voided}
            columns={[
              { label: 'Ticket number', className: 'whitespace-nowrap', value: (one) => one.number }, { label: 'Pax name', value: (one) => paxNames(one, invoice.passengers) }, { label: 'Void date', value: ({ voided }) => formatDate(voided.date) },
              { label: 'Customer charge', className: right, value: ({ voided }) => money(voided.totals.customer.companyNet) }, { label: 'Supplier charge', className: right, value: ({ voided }) => money(voided.totals.supplier.companyNet) },
              { label: 'Reason', value: ({ voided }) => <>{voided.reason}<span className="block text-muted-foreground">{voided.own ? 'We cancelled it ourselves. ' : ''}{voided.user}</span></> },
              { label: 'Actions', className: 'py-1', value: (one) => can('ticket-voids:delete') && !invoice.locked && <Button type="button" variant="ghost" size="sm" onClick={() => setUndoing(one)}><Undo2 /> Take back</Button> },
            ]}
          />
        </Section>
      )}
      <Section title="Passengers">
        <DataTable
          caption="Passengers" rows={invoice.passengers} empty="There is no passenger on this invoice."
          columns={[
            { label: 'Name', value: (pax) => pax.name }, { label: 'Type', value: (pax) => pax.type }, { label: 'Passport no.', value: (pax) => pax.passport }, { label: 'Passport expiry date', value: (pax) => formatDate(pax.passportExpiry) },
            { label: 'CNIC', value: (pax) => pax.cnic }, { label: 'Phone', value: (pax) => pax.phone }, { label: 'Nationality', value: (pax) => pax.nationality?.name },
          ]}
        />
      </Section>
      {invoice.documents.length > 0 && (
        <Section title="Documents">
          <DataTable caption="Documents" rows={invoice.documents} rowKey={(one) => `${one.document._id} ${one.reference} ${one.status}`} columns={[{ label: 'Document', value: (one) => one.document.name }, { label: 'Reference', value: (one) => one.reference }, { label: 'Status', value: (one) => one.status }, { label: 'NOD', className: right, value: (one) => one.count }]} />
        </Section>
      )}
      <Section title="History" description="Every change, with the old and new values. Nothing here can be removed."><History entries={invoice.history} /></Section>
      <Button variant="outline" asChild><Link to="/sale-invoices" viewTransition>Back to sale invoices</Link></Button>
      <VoidTicket invoice={invoice} booking={voiding} onClose={() => setVoiding(null)} />
      <UndoVoid invoice={invoice} booking={undoing} onClose={() => setUndoing(null)} />
    </Page>
  );
}

// One booking, closed until it is clicked. A refund shows its rows with it too, as the money that is given back. `children` are buttons under its details.
export function Booking({ booking, pax, isRefund, children }) {
  const money = useMoney();
  const { charges, totals, officer } = booking;
  const names = [...new Set(charges.filter((charge) => charge.amount).map((charge) => charge.name))];
  const amountOf = (name, side) => { const charge = charges.find((one) => one.name === name && one.side === side); return charge?.amount ? `${charge.effect === 'less' ? '-' : ''}${money(charge.companyAmount)}` : ''; };
  const isTicket = booking.service === 'Ticket';
  const shared = { 'Customer rate': rateText(booking.customerRate), 'Supplier rate': rateText(booking.supplierRate), ...Object.fromEntries(booking.dynamicFields.map(({ field, value }) => [field.name, value])) };
  const facts = !isTicket ? { ...serviceFacts(booking), ...shared } : {
    Supplier: booking.supplier.name, Airline: booking.vendor.name, 'Ticket type': booking.ticketType?.name, 'Document type': booking.documentType, PNR: booking.pnr, 'XO no.': booking.xo, 'PNR group': booking.block && `${booking.block.title}, seat ${booking.seat ?? 'not given yet'}`, 'Issue date': formatDate(booking.issueDate),
    'Adjustment date': formatDate(booking.ownDate), Category: booking.category?.name, 'Booking status': booking.status, GDS: booking.gds?.name, 'Tour code': booking.tourCode,
    'Conjunction tickets': booking.conjunctions.map((one) => one.number).join(', '), Remarks: booking.remarks, ...shared,
  };
  return (
    <details className="group border-b">
      <summary className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-3 text-sm hover:bg-muted">
        <span className="font-semibold text-navy">{booking.number || (isTicket ? 'No ticket number yet' : 'No booking number')}</span><span>{pax}</span><span className="text-muted-foreground">{isTicket ? sectorText(booking) : describeService(booking)}</span>
        {booking.refundStatus && <span className="font-semibold text-signal">{booking.refundStatus}</span>}
        <span className="ml-auto flex flex-wrap gap-x-6">{[['Customer', totals.customer.companyNet], ['Supplier', totals.supplier.companyNet], [isRefund ? 'Margin given back' : 'Margin', isRefund ? -totals.margin : totals.margin]].map(([label, amount]) => <span key={label} className="whitespace-nowrap">{label} <span className="font-semibold">{money(amount)}</span></span>)}</span>
      </summary>
      <div className="appear flex flex-col gap-6 pt-2 pb-6">
        {booking.outdated && <p className="border-l-4 border-signal pl-3 text-sm">The charge settings have changed since this booking was saved. Edit it to use the new ones.</p>}
        <FactGrid facts={facts} />
        {booking.flights?.length > 0 && (
          <DataTable
            caption="Flight details" rows={booking.flights.map((flight, index) => ({ ...flight, _id: index }))}
            columns={[{ label: 'Sector', value: (one) => one.sector }, { label: 'Flight date', value: (one) => formatDate(one.date) }, { label: 'ETD', value: (one) => one.departure }, { label: 'ETA', value: (one) => one.arrival }, { label: 'Flight no.', value: (one) => one.flight }, { label: 'Arrival date', value: (one) => formatDate(one.arrivalDate) }]}
          />
        )}
        {booking.routes.length > 0 && (
          <DataTable
            caption="Routes" rows={booking.routes.map((route, index) => ({ ...route, _id: index }))}
            columns={[{ label: 'Route', value: (route) => `${route.from}-${route.to}` }, { label: 'Flight', value: (route) => `${route.airline}${route.flight}` }, { label: 'Class', value: (route) => route.flightClass?.name }, { label: 'Date', value: (route) => formatDate(route.date) }, { label: 'Departs', value: (route) => route.departure }, { label: 'Arrives', value: (route) => route.arrival }, { label: 'Fare basis', value: (route) => route.fareBasis }]}
          />
        )}
        <div className="relative max-w-xl overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Charges in company currency</caption>
            <thead><tr className="border-b-2 border-navy text-navy"><th scope="col" className="py-1.5 pr-3 text-left font-semibold">Charge</th><th scope="col" className="px-3 text-right font-semibold">Customer</th><th scope="col" className="px-3 text-right font-semibold">Supplier</th></tr></thead>
            <tbody>
              {names.map((name) => <tr key={name} className="border-b"><td className="py-1.5 pr-3">{name}</td><td className="px-3 text-right">{amountOf(name, 'customer')}</td><td className="px-3 text-right">{amountOf(name, 'supplier')}</td></tr>)}
              <tr className="font-semibold"><td className="py-1.5 pr-3">Total</td><td className="px-3 text-right">{money(totals.customer.companyNet)}</td><td className="px-3 text-right">{money(totals.supplier.companyNet)}</td></tr>
            </tbody>
          </table>
          {officer.amount > 0 && <p className="mt-2 text-sm text-muted-foreground">{isRefund ? 'Commission that the SPO gives back' : 'Commission of the SPO'}: {money(officer.amount)}{officer.percent ? ` (${formatAmount(officer.percent)}%)` : ''}</p>}
        </div>
        {children}
      </div>
    </details>
  );
}

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Pencil } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { formatAmount } from '@/lib/money';
import { paperOf } from '@/lib/invoicePapers';
import { REFUND_PRINTS } from '@/lib/refunds';
import { SERVICE_FORMS, SERVICE_NAMES } from '@/lib/serviceForms';
import { InvoiceStatus } from '@/pages/invoices/InvoiceMenu';
import { Printed } from '@/pages/invoices/InvoicePrint';
import { Booking, FactGrid, LinkTo } from '@/pages/invoices/InvoiceView';
import { RefundMenu } from '@/pages/refunds/RefundMenu';

// A row of a refund with the details of its booking, or of its own ticket when that was sold before go-live.
function shownRow(row, sale) {
  const booking = sale?.bookings.find((one) => one._id === row.booking) ?? {};
  return { dynamicFields: [], routes: [], conjunctions: [], paxes: [], ...booking, ...row.ticket, ...row, block: booking.block ?? row.ticket?.block, refundStatus: '', officer: row.officer ?? { amount: 0 } };
}

export function RefundView({ kind }) {
  const { id } = useParams();
  const can = useCan();
  const money = useMoney();
  const { data: ledger } = useLedger();
  const { data: refund, error, refetch } = useQuery({ queryKey: ['invoices', 'refund', id], queryFn: () => api(`${kind.api}/${id}`) });
  if (error) return <Page title="Refund invoice"><LoadError error={error} retry={refetch} /></Page>;
  if (!refund || !ledger) return <Page title="Refund invoice"><Loading /></Page>;
  const { sale } = refund;
  const { precision = 2 } = ledger.currencies.find((one) => one.code === refund.currency) ?? {};
  const isForeign = refund.currency !== ledger.currency;
  const own = (amount) => `${refund.currency} ${formatAmount(amount, 0, precision)}`;
  const facts = {
    Status: <InvoiceStatus invoice={refund} />, 'Refund type': refund.type, Customer: refund.customer.name, Branch: refund.branch.name, 'Refund date': formatDate(refund.date), 'Adjustment date': formatDate(refund.adjustmentDate),
    'Refund against': sale ? <>Sale invoice <LinkTo to={`/sale-invoices/${sale._id}`}>{sale.number}</LinkTo></> : `Ticket from before go-live${refund.oldInvoice ? `, invoice ${refund.oldInvoice}` : ''}`,
    'To the customer': <>{money(refund.total)}{isForeign && <span className="block text-muted-foreground">{own(refund.rows.reduce((sum, row) => sum + row.totals.customer.net, 0))}</span>}</>, 'From the supplier': money(refund.payable),
    'Not used or paid out yet': refund.free !== null && (isForeign ? own(refund.free) : money(refund.free)), 'Prepared by': refund.preparedBy, Remarks: refund.remarks,
  };
  const services = Object.keys(SERVICE_NAMES).map((service) => [service, refund.rows.filter((row) => row.service === service)]).filter(([, rows]) => rows.length);
  return (
    <Page
      title={refund.number}
      actions={(
        <>
          {can(`${kind.right}:update`) && refund.state !== 'deleted' && !refund.locked && <Button asChild><Link to={`${kind.path}/${id}/edit`} viewTransition><Pencil /> {refund.state === 'posted' ? 'Correct' : 'Edit'}</Link></Button>}
          <RefundMenu refund={refund} trigger={<Button variant="outline">Actions <ChevronDown /></Button>} />
        </>
      )}
    >
      <FactGrid facts={facts} className="mb-10" />
      {services.map(([service, rows], index) => (
        <Section key={service} title={SERVICE_FORMS[service]?.title ?? 'Tickets'} description={index ? undefined : 'What each one gives back. Open one to see its details and every charge.'}>
          {rows.map((row) => <Booking key={row._id} isRefund booking={shownRow(row, sale)} pax={row.people.map((pax) => pax.name).join(', ')} />)}
        </Section>
      ))}
      <Section title="History" description="Every change, with the old and new values. Nothing here can be removed."><History entries={refund.history} /></Section>
      <Button variant="outline" asChild><Link to={kind.path} viewTransition>Back to {kind.title.toLowerCase()}</Link></Button>
    </Page>
  );
}

export function RefundPrint({ kind }) {
  const { id, layout } = useParams();
  const { data: ledger } = useLedger();
  const { data: paper, error, refetch } = useQuery({ queryKey: ['invoices', 'refund paper', id], queryFn: () => api(`${kind.api}/${id}/paper`) });
  const title = REFUND_PRINTS[layout] ?? REFUND_PRINTS.summary;
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!paper || !ledger) return <Page title={title}><Loading /></Page>;
  const { precision = 2 } = ledger.currencies.find((one) => one.code === paper.currency) ?? {};
  return <Printed title={`${title}, ${paper.number}`} invoice={paper} paper={paperOf(REFUND_PRINTS[layout] ? layout : 'summary', paper, { precision, currency: paper.currency })} back={{ to: `${kind.path}/${id}`, label: 'Back to refund' }} />;
}

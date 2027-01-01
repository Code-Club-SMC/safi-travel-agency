import { Eye, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useStatusFilter } from '@/hooks/useStatusFilter';
import { formatDate } from '@/lib/format';
import { InvoiceStatus } from '@/pages/invoices/InvoiceMenu';
import { RefundMenu } from '@/pages/refunds/RefundMenu';
import { StartRefund } from '@/pages/refunds/StartRefund';

const CHOICES = [['all', 'All refunds'], ['draft', 'Drafts'], ['posted', 'Posted'], ['deleted', 'Deleted']];
// The list of one kind of refund. `kind` is an entry of REFUND_KINDS.
export function RefundInvoices({ kind }) {
  const can = useCan();
  const money = useMoney();
  const { isFiltered, params, filter } = useStatusFilter(CHOICES);
  const [adding, setAdding] = useState(false);
  const isOpening = kind.right === 'opening-refunds';
  const right = 'text-right whitespace-nowrap';
  const number = { label: 'Refund number', className: 'whitespace-nowrap', value: (refund) => <>{refund.number}{refund.type === 'Pending' && <span className="block text-muted-foreground">Pending</span>}</> };
  const columns = [
    ...(isOpening ? [
      { label: 'Date', value: (refund) => formatDate(refund.date) }, number, { label: 'Ticket number', className: 'whitespace-nowrap', value: (refund) => refund.ticketNumber }, { label: 'Customer name', value: (refund) => refund.customer.name }, { label: 'Supplier name', value: (refund) => refund.supplier },
      { label: 'Customer total', className: right, value: (refund) => money(refund.total) }, { label: 'Supplier total', className: right, value: (refund) => money(refund.payable) },
    ] : [
      number, { label: 'Invoice no.', className: 'whitespace-nowrap', value: (refund) => refund.invoice.number }, { label: 'Customer name', value: (refund) => refund.customer.name }, { label: 'Date', value: (refund) => formatDate(refund.date) }, { label: 'Adjustment date', value: (refund) => formatDate(refund.adjustmentDate) },
      { label: 'Against', value: () => 'Sale invoice' }, { label: 'Amount', className: right, value: (refund) => money(refund.total) },
    ]),
    { label: 'Status', value: (refund) => <InvoiceStatus invoice={refund} /> },
    {
      label: 'Actions', className: 'py-1', value: (refund) => (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`${kind.path}/${refund._id}`} viewTransition aria-label={`View ${refund.number}`}><Eye className="text-primary" /></Link></Button>
          {can(`${kind.right}:update`) && refund.state !== 'deleted' && !refund.locked && <Button variant="ghost" size="icon-sm" asChild><Link to={`${kind.path}/${refund._id}/edit`} viewTransition aria-label={`Edit ${refund.number}`}><Pencil className="text-primary" /></Link></Button>}
          <RefundMenu refund={refund} />
        </div>
      ),
    },
  ];
  const add = isOpening ? <Button asChild><Link to={`${kind.path}/add`} viewTransition><Plus /> {kind.add}</Link></Button> : <Button onClick={() => setAdding(true)}><Plus /> {kind.add}</Button>;
  return (
    <Page title={kind.title} actions={can(`${kind.right}:create`) && add}>
      <SearchList key={kind.path} name={kind.api.slice(1)} searchLabel={isOpening ? 'Search number, customer, pax, ticket or PNR' : 'Search number, invoice, customer, pax or ticket'} params={params} filters={filter} columns={columns} empty={isFiltered ? 'No refund matches these filters.' : 'There are no refunds yet.'} />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>Add refund</DialogTitle><DialogDescription>Give the number of the sale invoice, or find it by a ticket or a PNR.</DialogDescription></DialogHeader>
          <StartRefund />
        </DialogContent>
      </Dialog>
    </Page>
  );
}

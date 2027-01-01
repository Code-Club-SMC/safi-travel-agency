import { useQuery } from '@tanstack/react-query';
import { LoadError, Loading, Page } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { optionsOf } from '@/lib/invoices';

const REFRESH = ['seat-allocations', 'pnr-blocks', 'invoices'];
export function SeatAllocations() {
  const money = useMoney();
  const { data: options, error, refetch } = useQuery({ queryKey: ['pnr-blocks', 'options'], queryFn: () => api('/pnr-blocks/options') });
  if (error) return <Page title="Seat allocation"><LoadError error={error} retry={refetch} /></Page>;
  if (!options) return <Page title="Seat allocation"><Loading /></Page>;
  return (
    <RecordPage
      name="seat-allocations" title="Seat allocation" what="allocation" needsReason also={REFRESH} empty="No seats are kept for a customer yet." nameOf={(one) => `of ${one.customer.name}, ${one.block.title}`}
      intro="Keeps free seats of a PNR block for one customer. Nothing is posted: the sale is made with an invoice, which then takes these seats first."
      note="The price is a reminder for the person who makes the invoice."
      columns={[
        { label: 'Customer', value: (one) => one.customer.name }, { label: 'Allocation date', value: (one) => formatDate(one.date) }, { label: 'PNR block', value: (one) => one.block.title }, { label: 'No. of seats', className: 'text-right', value: (one) => one.count },
        { label: 'Sale price', className: 'text-right', value: (one) => money(one.price) }, { label: 'Status', value: (one) => <KeepButton allocation={one} /> },
      ]}
      fields={[
        { name: 'customer', label: 'Customer', type: 'search', required: true, options: optionsOf(options.customers) },
        { name: 'block', label: 'PNR block', type: 'search', required: true, options: options.blocks.map((one) => ({ _id: one._id, code: one.pnr, title: `${one.title}, ${one.free} free` })) },
        { name: 'date', label: 'Allocation date', type: 'date', required: true, first: today() }, { name: 'count', label: 'No. of seats', type: 'whole', required: true },
        { name: 'price', label: 'Sale price per seat', type: 'amount', required: true }, { name: 'remarks', label: 'Remarks', maxLength: 500 },
      ]}
    />
  );
}

function KeepButton({ allocation }) {
  const can = useCan();
  const isKept = allocation.state === 'Allocated';
  const run = useSave({ success: isKept ? 'Seats are free again' : 'Seats allocated', refresh: REFRESH });
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {allocation.state}
      {can('seat-allocations:update') && <Button variant="link" size="sm" className="h-auto p-0" disabled={run.isPending} onClick={() => run.mutate({ path: `/seat-allocations/${allocation._id}/${isKept ? 'unallocate' : 'allocate'}`, method: 'POST', body: { version: allocation.__v } })}>{isKept ? 'Unallocate' : 'Allocate'}</Button>}
    </span>
  );
}

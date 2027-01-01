import { useQuery } from '@tanstack/react-query';
import { SearchField } from '@/components/AccountField';
import { api } from '@/lib/api';
import { optionsOf } from '@/lib/invoices';
import { kindOf } from '@/lib/refunds';
import { BatchPage } from '@/pages/vouchers/BatchVouchers';

const PAGES = {
  post: {
    title: 'Batch refund posting', button: 'Post', done: 'posted', right: 'refund-posting:update', filter: { all: true, state: 'draft' },
    intro: 'Drafts that are not in the ledger yet.', empty: 'There are no drafts to post.', question: 'Each refund is worked out again and posted on its own, so one that fails does not stop the others.',
  },
  unpost: {
    title: 'Batch refund unposting', button: 'Unpost', done: 'unposted', right: 'refund-unposting:update', filter: { all: true, state: 'posted', locked: 'no' }, needsReason: true,
    intro: 'Posted refunds that are not locked. Unposting makes them drafts again.', empty: 'There are no posted refunds to unpost.', question: 'Their ledger entries are cancelled by reversals, so the customers owe the money again.',
  },
  delete: {
    title: 'Batch refund delete', button: 'Delete', done: 'deleted', right: 'refund-delete:delete', filter: { all: true, locked: 'no' }, needsReason: true, destructive: true,
    intro: 'Drafts and posted refunds that are not locked.', empty: 'There are no refunds to delete.', question: 'They keep their numbers and history, and can only be viewed afterwards. Posted ones are cancelled in the ledger by reversals.',
  },
};

export function BatchRefunds({ action }) {
  const { data: options } = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  return (
    <BatchPage
      {...PAGES[action]} action={action} path="/refunds" what="refund" filters={{ from: '', to: '', customer: '' }}
      fields={(form) => <SearchField form={form} name="customer" label="Customer" options={optionsOf(options?.customers ?? [])} emptyLabel="All" />}
      linkOf={(refund) => `${kindOf(refund).path}/${refund._id}`} numberLabel="Refund number" more={[{ label: 'Customer name', value: (refund) => refund.customer.name }, { label: 'Refund against', value: (refund) => refund.invoice?.number ?? refund.oldInvoice }]} amount={{ label: 'Amount', of: (refund) => refund.total }}
    />
  );
}

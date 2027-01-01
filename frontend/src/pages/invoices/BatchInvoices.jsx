import { useQuery } from '@tanstack/react-query';
import { SearchField } from '@/components/AccountField';
import { api } from '@/lib/api';
import { optionsOf } from '@/lib/invoices';
import { BatchPage } from '@/pages/vouchers/BatchVouchers';

const PAGES = {
  post: {
    title: 'Batch invoice posting', button: 'Post', done: 'posted', right: 'invoice-posting:update', filter: { state: 'draft', type: 'Booking' },
    intro: 'Drafts that are not in the ledger yet.', empty: 'There are no drafts to post.', question: 'Each invoice is posted on its own, so one that fails does not stop the others.',
  },
  unpost: {
    title: 'Batch invoice unposting', button: 'Unpost', done: 'unposted', right: 'invoice-unposting:update', filter: { state: 'posted', locked: 'no' }, needsReason: true,
    intro: 'Posted invoices that are not locked. Unposting makes them drafts again.', empty: 'There are no posted invoices to unpost.', question: 'Their ledger entries are cancelled by reversals, and money that settled them stays on the accounts of the customers.',
  },
  delete: {
    title: 'Batch invoice delete', button: 'Delete', done: 'deleted', right: 'invoice-delete:delete', filter: { locked: 'no' }, needsReason: true, destructive: true,
    intro: 'Drafts, quotations and posted invoices that are not locked.', empty: 'There are no invoices to delete.', question: 'They keep their numbers and history, and can only be viewed afterwards. Posted ones are cancelled in the ledger by reversals.',
  },
};

export function BatchInvoices({ action }) {
  const { data: options } = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  return (
    <BatchPage
      {...PAGES[action]} action={action} path="/invoices" what="invoice" filters={{ from: '', to: '', customer: '' }}
      fields={(form) => <SearchField form={form} name="customer" label="Customer" options={optionsOf(options?.customers ?? [])} emptyLabel="All" />}
      linkOf={(invoice) => `/sale-invoices/${invoice._id}`} numberLabel="Invoice number" more={[{ label: 'Invoice type', value: (invoice) => invoice.type }]} amount={{ label: 'Amount', of: (invoice) => invoice.total }}
    />
  );
}

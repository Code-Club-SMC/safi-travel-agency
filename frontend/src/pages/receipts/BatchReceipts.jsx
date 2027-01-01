import { useQuery } from '@tanstack/react-query';
import { SearchField } from '@/components/AccountField';
import { SelectField } from '@/components/Fields';
import { asOptions } from '@/hooks/useLists';
import { api } from '@/lib/api';
import { RECEIPT_PAGES, receiptPage } from '@/lib/receipts';
import { BatchPage } from '@/pages/vouchers/BatchVouchers';

const PAGES = {
  post: {
    title: 'Receipt posting', button: 'Post', done: 'posted', right: 'receipt-posting:update', filter: { state: 'draft' },
    intro: 'Drafts that are not in the ledger yet.', empty: 'There are no drafts to post.', question: 'Each receipt is posted on its own, so one that fails does not stop the others.',
  },
  unpost: {
    title: 'Receipt unposting', button: 'Unpost', done: 'unposted', right: 'receipt-unposting:update', filter: { state: 'posted', locked: 'no' }, needsReason: true,
    intro: 'Posted receipts that are not locked. Unposting makes them drafts again.', empty: 'There are no posted receipts to unpost.', question: 'Their ledger entries are cancelled by reversals, and the invoices they settled are due again.',
  },
  delete: {
    title: 'Receipt delete', button: 'Delete', done: 'deleted', right: 'receipt-delete:delete', filter: { locked: 'no' }, needsReason: true, destructive: true,
    intro: 'Drafts and posted receipts that are not locked.', empty: 'There are no receipts to delete.', question: 'They keep their numbers and history, and can only be viewed afterwards. Posted ones are cancelled in the ledger by reversals.',
  },
};
const TYPES = RECEIPT_PAGES.map((page) => ({ value: page.name, label: page.title }));

export function BatchReceipts({ action }) {
  const { data: parties } = useQuery({ queryKey: ['receipts', 'batch-parties'], queryFn: () => api('/receipts/batch-parties') });
  return (
    <BatchPage
      {...PAGES[action]}
      action={action}
      path="/receipts"
      what="receipt"
      dateLabel="Receipt date"
      filters={{ from: '', to: '', kind: '', party: '' }}
      ready={({ kind }) => (kind ? {} : { kind: 'Voucher type is required.' })}
      fields={(form) => {
        const { party } = RECEIPT_PAGES.find((page) => page.name === form.values.kind) ?? {};
        const typed = { ...form, set: (name, value) => { form.set(name, value); if (name === 'kind') form.set('party', ''); } };
        return (
          <>
            <SelectField form={typed} name="kind" label="Voucher type" required options={TYPES} />
            {party && <SearchField form={form} name="party" label={party === 'customer' ? 'Customer' : 'Supplier'} options={asOptions(parties?.[party] ?? [])} emptyLabel="All" />}
          </>
        );
      }}
      linkOf={(receipt) => `/${receiptPage(receipt.purpose).name}/${receipt._id}`}
      amount={{ label: 'Amount', of: (receipt) => receipt.amount }}
    />
  );
}

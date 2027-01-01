import { Eye, Lock, Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useStatusFilter } from '@/hooks/useStatusFilter';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { VoucherMenu } from '@/pages/vouchers/VoucherMenu';

const STATES = { draft: ['Draft', 'text-signal'], posted: ['Posted', 'text-navy'], deleted: ['Deleted', 'text-muted-foreground'] };
export function VoucherStatus({ voucher: { state, locked } }) {
  const [label, colour] = STATES[state];
  return <span className={cn('inline-flex items-center gap-1 font-semibold', colour)}>{label}{locked && <Lock className="size-3.5" aria-label="Locked" />}</span>;
}

export function JournalVouchers() {
  const can = useCan();
  const money = useMoney();
  const { isFiltered, params, filter } = useStatusFilter([['all', 'All vouchers'], ...Object.entries(STATES).map(([value, [label]]) => [value, label])]);
  const columns = [
    { label: 'Date', value: (voucher) => formatDate(voucher.date) },
    { label: 'Voucher number', className: 'whitespace-nowrap', value: (voucher) => voucher.number },
    { label: 'Account', value: (voucher) => voucher.account },
    { label: 'Reference no.', value: (voucher) => voucher.reference },
    { label: 'Amount', className: 'text-right', value: (voucher) => money(voucher.total) },
    { label: 'Status', value: (voucher) => <VoucherStatus voucher={voucher} /> },
    {
      label: 'Actions',
      className: 'py-1',
      value: (voucher) => (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/journal-vouchers/${voucher._id}`} viewTransition aria-label={`View ${voucher.number}`}><Eye className="text-primary" /></Link></Button>
          {can('journal-vouchers:update') && voucher.state !== 'deleted' && !voucher.locked && <Button variant="ghost" size="icon-sm" asChild><Link to={`/journal-vouchers/${voucher._id}/edit`} viewTransition aria-label={`Edit ${voucher.number}`}><Pencil className="text-primary" /></Link></Button>}
          <VoucherMenu voucher={voucher} />
        </div>
      ),
    },
  ];
  return (
    <Page title="Journal vouchers" actions={can('journal-vouchers:create') && <Button asChild><Link to="/journal-vouchers/add" viewTransition><Plus /> Add voucher</Link></Button>}>
      <SearchList name="vouchers" searchLabel="Search vouchers" params={params} filters={filter} columns={columns} empty={isFiltered ? 'No voucher matches these filters.' : 'There are no vouchers here yet. A journal voucher moves an amount between accounts without touching cash or bank.'} />
    </Page>
  );
}

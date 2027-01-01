import { Eye, Lock, Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useStatusFilter } from '@/hooks/useStatusFilter';
import { formatDate } from '@/lib/format';
import { formatAmount } from '@/lib/money';
import { cn } from '@/lib/utils';
import { ReceiptMenu } from '@/pages/receipts/ReceiptMenu';

const STATES = { draft: ['Draft', 'text-signal'], posted: ['Posted', 'text-navy'], bounced: ['Bounced', 'text-destructive'], deleted: ['Deleted', 'text-muted-foreground'] };
export function ReceiptStatus({ receipt: { state, locked, chequeStatus, postDated } }) {
  const [label, colour] = STATES[state];
  return (
    <>
      <span className={cn('inline-flex items-center gap-1 font-semibold', colour)}>{label}{locked && <Lock className="size-3.5" aria-label="Locked" />}</span>
      {state === 'posted' && (postDated || (chequeStatus && chequeStatus !== 'Cleared')) && <span className="block text-muted-foreground">{postDated ? 'Post-dated' : chequeStatus}</span>}
    </>
  );
}
// The foreign amount, when there is one, below the amount in company currency.
export function ReceiptAmount({ receipt: { amount, currency, foreignAmount } }) {
  const money = useMoney();
  const { data: ledger } = useLedger();
  const { precision = 2 } = ledger?.currencies.find((item) => item.code === currency) ?? {};
  return <>{money(amount)}{currency && <span className="block text-muted-foreground">{currency} {formatAmount(foreignAmount, 0, precision)}</span>}</>;
}

export function Receipts({ page: { name, title, what, party } }) {
  const can = useCan();
  const { isFiltered, params, filter } = useStatusFilter([['all', 'All statuses'], ...Object.entries(STATES).map(([value, [label]]) => [value, label])]);
  const columns = [
    { label: 'Receipt date', value: (receipt) => formatDate(receipt.date) },
    { label: 'Voucher number', className: 'whitespace-nowrap', value: (receipt) => receipt.number },
    { label: party ? 'Client name' : 'Paid to or received from', value: (receipt) => receipt.party?.name ?? receipt.target?.title },
    { label: 'Cash or bank', value: (receipt) => receipt.account?.title },
    { label: 'Amount', className: 'text-right whitespace-nowrap', value: (receipt) => <ReceiptAmount receipt={receipt} /> },
    { label: 'Status', value: (receipt) => <ReceiptStatus receipt={receipt} /> },
    {
      label: 'Actions',
      className: 'py-1',
      value: (receipt) => (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/${name}/${receipt._id}`} viewTransition aria-label={`View ${receipt.number}`}><Eye className="text-primary" /></Link></Button>
          {can(`${name}:update`) && ['draft', 'posted'].includes(receipt.state) && !receipt.locked && <Button variant="ghost" size="icon-sm" asChild><Link to={`/${name}/${receipt._id}/edit`} viewTransition aria-label={`Edit ${receipt.number}`}><Pencil className="text-primary" /></Link></Button>}
          <ReceiptMenu receipt={receipt} />
        </div>
      ),
    },
  ];
  return (
    <Page title={title} actions={can(`${name}:create`) && <Button asChild><Link to={`/${name}/add`} viewTransition><Plus /> Add {what}</Link></Button>}>
      <SearchList name="receipts" searchLabel={`Search ${title.toLowerCase()}`} params={{ kind: name, ...params }} filters={filter} columns={columns} empty={isFiltered ? 'Nothing matches these filters.' : `There are no ${title.toLowerCase()} here yet.`} />
    </Page>
  );
}

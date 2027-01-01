import { useQuery } from '@tanstack/react-query';
import { Bell as BellIcon, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Segments } from '@/components/Segments';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, today } from '@/lib/format';
import { formatAmount } from '@/lib/money';
import { cn } from '@/lib/utils';
import { MessageDialog } from '@/pages/notifications/MessageDialog';

// `page` is where the work is done, `button` starts it there, and `use` are the ready-made messages about it.
const KINDS = {
  'customer-payment': { label: 'Customer payment', page: 'customer-receipts', button: 'Add receipt', use: 'Customer payment' },
  'supplier-payment': { label: 'Supplier payment', page: 'supplier-payments', button: 'Add payment', use: 'Supplier payment' },
  'give-back': { label: 'Money to give back', page: 'customer-payments', button: 'Add payment', use: 'Money to give back' },
  cheque: { label: 'Cheque to clear' },
  message: { label: 'WhatsApp message to send' },
  books: { label: 'Fault in the books' },
};
const linkOf = (row) => (row.kind === 'message' ? `/whatsapp-messages?message=${row.document}` : row.link ?? `/notifications?search=${encodeURIComponent(row.title)}`);
const amountOf = (row, amount = row.amount) => `${row.currency} ${formatAmount(amount, 0, row.precision)}`;

// When it has to be done: only a customer has a due date.
function When({ row }) {
  if (!row.due) return <>Since {formatDate(row.since)}</>;
  const day = today();
  if (row.due > day) return <>Due on {formatDate(row.due)}</>;
  if (row.due === day) return <span className="font-semibold text-signal">Due today</span>;
  return (
    <>
      <span className="font-semibold text-signal">Overdue since {formatDate(row.due)}</span>
      {row.overdue < row.amount && <span className="block text-muted-foreground">{amountOf(row, row.overdue)} of it</span>}
    </>
  );
}

export function Notifications() {
  const can = useCan();
  const [address, setAddress] = useSearchParams();
  const state = address.get('state') === 'done' ? 'done' : 'open';
  const kind = KINDS[address.get('kind')] ? address.get('kind') : 'all';
  const [writing, setWriting] = useState(null);
  const set = (changes) => setAddress(Object.fromEntries(Object.entries({ state, kind, ...changes }).filter(([, value]) => !['open', 'all'].includes(value))), { replace: true });
  const isOpen = state === 'open';

  const columns = [
    {
      label: isOpen ? 'What is to be done' : 'What was done',
      className: 'min-w-56',
      value: (row) => (
        <div className={cn(isOpen && 'relative pl-5 before:absolute before:top-1.5 before:left-0 before:size-2 before:rounded-full before:bg-signal')}>
          <span className="block text-muted-foreground">{KINDS[row.kind].label}</span>
          <span className={cn('block', isOpen && 'font-semibold text-navy')}>{row.title}</span>
          {row.detail && <span className="block text-muted-foreground">{row.detail}</span>}
        </div>
      ),
    },
    {
      label: 'Amount', className: 'text-right whitespace-nowrap', value: (row) => row.amount !== null && row.amount !== undefined && (
        <>
          <span className={cn(isOpen && 'font-semibold')}>{amountOf(row)}</span>
          {row.parts?.map((part) => <span key={part.name} className="block text-muted-foreground">{part.name} {formatAmount(part.amount, 0, row.precision)}</span>)}
        </>
      ),
    },
    ...(isOpen ? [
      { label: 'When', className: 'whitespace-nowrap', value: (row) => <><When row={row} />{row.remindedAt && <span className="block text-muted-foreground">Message sent {formatDate(today(row.remindedAt))}</span>}</> },
      {
        label: 'Actions',
        className: 'py-1',
        value: (row) => {
          const { page, button, use } = KINDS[row.kind];
          return (
            <div className="flex flex-wrap gap-1">
              {row.kind === 'message' && can('whatsapp-messages:update') && <Button variant="outline" size="sm" onClick={() => setWriting({ message: row.document })}><MessageCircle /> Send</Button>}
              {row.link && <Button variant="outline" size="sm" asChild><Link to={row.link} viewTransition>Open</Link></Button>}
              {page && can(`${page}:create`) && <Button variant="outline" size="sm" asChild><Link to={`/${page}/add?party=${row.party}`} viewTransition>{button}</Link></Button>}
              {use && can('whatsapp-messages:create') && <Button variant="outline" size="sm" onClick={() => setWriting({ party: row.party, use })}><MessageCircle /> WhatsApp</Button>}
            </div>
          );
        },
      },
    ] : [
      { label: 'Open from', className: 'whitespace-nowrap', value: (row) => formatDateTime(row.openedAt) },
      { label: 'Done', className: 'whitespace-nowrap', value: (row) => formatDateTime(row.doneAt) },
    ]),
  ];
  return (
    <Page title="Notifications">
      <p className="mb-5 max-w-prose text-sm text-muted-foreground">Each one stays here until its work is done. It then goes to Done by itself, and comes back when the work is undone, such as by a bounced cheque.</p>
      <div className="mb-4"><Segments label="Notifications" value={state} onChange={(value) => set({ state: value })} options={[{ value: 'open', label: 'To do' }, { value: 'done', label: 'Done' }]} /></div>
      <SearchList
        key={`${state} ${kind} ${address.get('search') ?? ''}`} name="notifications" searchLabel="Search notifications" first={address.get('search') ?? ''} params={{ state, ...(kind !== 'all' && { kind }) }} columns={columns} empty={isOpen ? 'Nothing is waiting. Everything is done.' : 'Nothing was completed yet.'}
        filters={(
          <Select value={kind} onValueChange={(value) => set({ kind: value })}>
            <SelectTrigger aria-label="Kind" className="mb-4 w-56"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">{[['all', 'All kinds'], ...Object.entries(KINDS).map(([value, { label }]) => [value, label])].map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        )}
      />
      <MessageDialog start={writing} onClose={() => setWriting(null)} />
    </Page>
  );
}

// The bell in the corner of every page. It counts what is still to be done, so opening it changes nothing.
export function Bell() {
  const can = useCan();
  const { data } = useQuery({ queryKey: ['notifications', 'bell'], queryFn: () => api('/notifications?size=6'), enabled: can('notifications:view'), refetchInterval: 60_000 });
  if (!can('notifications:view')) return null;
  const count = data?.total ?? 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={count ? `Notifications: ${count} to do` : 'Notifications: nothing to do'} className="relative grid size-10 shrink-0 place-items-center rounded-md bg-background text-navy outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <BellIcon className="size-5" />
        {count > 0 && <span className="absolute top-0.5 right-0 min-w-5 rounded-full bg-signal px-1 text-center text-xs leading-5 font-semibold text-white">{count > 99 ? '99+' : count}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96 max-w-[calc(100vw-2rem)]">
        <p className="px-2 py-1.5 font-semibold text-navy">{count ? `${count} to do` : 'Nothing is waiting'}</p>
        {data?.rows.map((row) => (
          <DropdownMenuItem key={row._id} asChild>
            <Link to={linkOf(row)} className="items-start gap-3">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-signal" />
              <span className="min-w-0 flex-1"><span className="block text-muted-foreground">{KINDS[row.kind].label}</span><span className="block font-semibold text-navy">{row.title}</span>{row.kind !== 'message' && <span className="block"><When row={row} /></span>}</span>
              {row.amount !== undefined && <span className="shrink-0 font-semibold">{amountOf(row)}</span>}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/notifications" className="justify-center font-semibold text-primary">Show all notifications</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

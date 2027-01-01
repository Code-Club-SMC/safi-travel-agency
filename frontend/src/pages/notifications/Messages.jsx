import { CheckCheck, MessageCircle, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Page } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { useStatusFilter } from '@/hooks/useStatusFilter';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MessageDialog } from '@/pages/notifications/MessageDialog';

const STATES = { waiting: ['To send', 'text-signal'], sent: ['Sent', 'text-navy'], cancelled: ['Cancelled', 'text-muted-foreground'] };

// `?invoice=` starts the message of an invoice, and `?message=` opens a saved one.
export function Messages() {
  const can = useCan();
  const [address, setAddress] = useSearchParams();
  const [writing, setWriting] = useState(() => {
    const { invoice, message } = Object.fromEntries(address);
    return invoice ? { invoice, use: 'Invoice' } : message ? { message } : null;
  });
  const close = () => {
    setWriting(null);
    setAddress((now) => { now.delete('invoice'); now.delete('message'); return now; }, { replace: true });
  };
  const [asking, setAsking] = useState(null); // { message, action }
  const [last, setLast] = useState(null);
  if (asking && asking !== last) setLast(asking);
  const isCancel = last?.action === 'cancel';
  const act = useSave({ success: isCancel ? 'Message cancelled' : 'Marked as sent', refresh: ['whatsapp-messages'], onDone: () => setAsking(null) });
  const { isFiltered, params, filter } = useStatusFilter([['all', 'All statuses'], ...Object.entries(STATES).map(([value, [label]]) => [value, label])]);
  const columns = [
    { label: 'Written', className: 'whitespace-nowrap', value: (row) => <>{formatDateTime(row.createdAt)}<span className="block text-muted-foreground">{row.preparedBy}</span></> },
    { label: 'Message', className: 'min-w-56', value: (row) => <><span className="font-semibold">{row.title}</span><span className="line-clamp-2 text-muted-foreground">{row.text}</span></> },
    { label: 'Receiver', value: (row) => <>{row.receiver}<span className="block whitespace-nowrap text-muted-foreground">+{row.number}</span></> },
    { label: 'Status', value: (row) => <><span className={cn('font-semibold whitespace-nowrap', STATES[row.state][1])}>{STATES[row.state][0]}</span>{row.closedAt && <span className="block text-muted-foreground">{row.closedBy}, {formatDateTime(row.closedAt)}</span>}</> },
    {
      label: 'Actions',
      className: 'py-1',
      value: (row) => row.state === 'waiting' && can('whatsapp-messages:update') && (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" aria-label={`Send to ${row.receiver} on WhatsApp`} title="Send on WhatsApp" onClick={() => setWriting({ message: row._id })}><MessageCircle className="text-primary" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Mark the message to ${row.receiver} as sent`} title="Mark as sent" onClick={() => setAsking({ message: row, action: 'sent' })}><CheckCheck className="text-primary" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Cancel the message to ${row.receiver}`} title="Cancel" onClick={() => setAsking({ message: row, action: 'cancel' })}><X className="text-destructive" /></Button>
        </div>
      ),
    },
  ];
  return (
    <Page title="WhatsApp messages" actions={can('whatsapp-messages:create') && <Button onClick={() => setWriting({})}><Plus /> New message</Button>}>
      <SearchList name="whatsapp-messages" searchLabel="Search messages" params={params} filters={filter} columns={columns} empty={isFiltered ? 'No message matches this filter.' : 'There are no messages yet. Write one with New message, or start one from a notification or an invoice.'} />
      <MessageDialog start={writing} onClose={close} />
      <ConfirmDialog
        open={Boolean(asking)} onClose={() => setAsking(null)} destructive={isCancel} pending={act.isPending} reason={isCancel ? 'optional' : undefined}
        title={isCancel ? `Cancel the message to ${last?.message.receiver}?` : `Was the message to ${last?.message.receiver} sent?`}
        description={isCancel ? 'It stays in this list as cancelled, and leaves the notifications.' : 'Confirm it only when you pressed send in WhatsApp. It then leaves the notifications.'}
        confirmLabel={isCancel ? 'Cancel message' : 'Yes, it was sent'}
        onConfirm={(reason) => act.mutate({ path: `/whatsapp-messages/${asking.message._id}/${asking.action}`, method: 'POST', body: { version: asking.message.__v, reason } })}
      />
    </Page>
  );
}

const USES = ['Customer payment', 'Supplier payment', 'Money to give back', 'Invoice', 'General'];
export const MessageTemplates = () => (
  <RecordPage
    name="message-templates"
    title="Ready-made messages"
    what="ready-made message"
    intro={<>These words are filled in when a message is written: {'{name}'}, {'{agency}'}, {'{branch}'} and {'{date}'}. Messages about money also know {'{amount}'}, and for customers {'{overdue}'} and {'{due}'}. Messages about an invoice know {'{invoice}'} and {'{amount}'}.</>}
    also={['whatsapp-messages']}
    columns={[
      { label: 'Name', value: (row) => row.name }, { label: 'Used for', value: (row) => row.use }, { label: 'Text', className: 'min-w-72', value: (row) => row.text }, { label: 'Active', value: (row) => (row.active ? 'Yes' : 'No') },
    ]}
    fields={[
      { name: 'name', label: 'Name', required: true, maxLength: 100 },
      { name: 'use', label: 'Used for', required: true, type: 'select', options: USES.map((value) => ({ value, label: value })) },
      { name: 'text', label: 'Text', required: true, multiline: true, rows: 6, maxLength: 1000, className: 'sm:col-span-2' },
      { name: 'active', label: 'Active', type: 'tick', first: true },
    ]}
    nameOf={(record) => record.name}
    empty="There are no ready-made messages yet."
  />
);

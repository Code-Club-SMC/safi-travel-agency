import { CheckCheck, FileText, Hotel, Lock, LockOpen, MessageCircle, Printer, Trash2, Undo2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import { DocumentMenu } from '@/components/DocumentMenu';
import { useCan } from '@/hooks/useMe';
import { PRINTS } from '@/lib/invoices';
import { cn } from '@/lib/utils';
import { VOUCHERS } from '@/pages/vouchers/VoucherPaper';

const STATES = { draft: ['Draft', 'text-signal'], posted: ['Posted', 'text-navy'], deleted: ['Deleted', 'text-muted-foreground'] };
export function InvoiceStatus({ invoice: { state, locked, type } }) {
  const [label, colour] = type === 'Quotation' && state === 'draft' ? ['Quotation', 'text-foreground'] : STATES[state];
  return <span className={cn('inline-flex items-center gap-1 font-semibold', colour)}>{label}{locked && <Lock className="size-3.5" aria-label="Locked" />}</span>;
}

const own = (action) => `sale-invoices:${action}`;
const [POST, UNPOST] = ['invoice-posting:update', 'invoice-unposting:update'];
const isFree = ({ state, locked }) => state === 'posted' && !locked;
const isBooking = ({ type }) => type === 'Booking';
const ACTIONS = {
  post: { label: 'Post', done: 'posted', icon: CheckCheck, needs: [POST], when: (invoice) => invoice.state === 'draft' && isBooking(invoice) },
  convert: { label: 'Make a booking', done: 'is now a draft booking', icon: FileText, needs: [own('create')], when: (invoice) => invoice.state === 'draft' && !isBooking(invoice) },
  unpost: { label: 'Unpost', done: 'unposted', icon: Undo2, needs: [UNPOST], when: isFree, question: 'It goes back to a draft. Its ledger entries are cancelled by reversals, and money that settled it stays on the account of the customer.' },
  lock: { label: 'Lock', done: 'locked', icon: Lock, needs: [own('lock')], when: isFree },
  unlock: { label: 'Unlock', done: 'unlocked', icon: LockOpen, needs: [own('unlock')], when: ({ locked }) => locked, question: 'It can then be corrected, unposted or deleted again.' },
  delete: { label: 'Delete', done: 'deleted', icon: Trash2, needs: [own('delete')], when: ({ state }) => state === 'draft', destructive: true, question: 'It keeps its number and history, and can only be viewed afterwards.' },
  deletePosted: {
    path: 'delete', label: 'Delete', done: 'deleted', icon: Trash2, needs: [own('delete'), UNPOST], when: isFree, destructive: true,
    question: 'It keeps its number and history, and can only be viewed afterwards. Its ledger entries are cancelled by reversals, and money that settled it stays on the account of the customer.',
  },
};

export function InvoiceMenu({ invoice, trigger }) {
  const navigate = useNavigate();
  const can = useCan();
  const actions = { ...ACTIONS, convert: { ...ACTIONS.convert, after: ({ _id }) => navigate(`/sale-invoices/${_id}/edit`, { viewTransition: true }) } };
  // The list of invoices does not know their services, so there the vouchers are left out.
  const services = new Set(invoice.bookings?.map?.((one) => one.service));
  const vouchers = invoice.state !== 'posted' ? [] : Object.entries(VOUCHERS).filter(([kind]) => can(`${kind}:view`) && [...services].some((service) => (kind === 'service-voucher' ? service !== 'Ticket' : service === 'Hotel' || (service === 'Transport' && kind === 'umrah-hotel-voucher'))));
  const prints = [
    ...(invoice.state === 'posted' && can('whatsapp-messages:create') ? [{ label: 'WhatsApp message', icon: MessageCircle, to: `/whatsapp-messages?invoice=${invoice._id}` }] : []),
    ...Object.entries(PRINTS).map(([layout, label]) => ({ label, icon: Printer, to: `/sale-invoices/${invoice._id}/print/${layout}` })),
    ...vouchers.map(([kind, label]) => ({ label, icon: Hotel, to: `/reports/${kind}?${new URLSearchParams({ invoiceNumber: invoice.number, branch: invoice.branch._id })}` })),
  ];
  return <DocumentMenu document={invoice} path="/invoices" what="invoice" actions={actions} prints={prints} trigger={trigger} />;
}

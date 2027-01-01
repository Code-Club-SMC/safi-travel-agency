import { CheckCheck, Lock, LockOpen, Printer, Trash2, Undo2 } from 'lucide-react';
import { DocumentMenu } from '@/components/DocumentMenu';
import { kindOf, REFUND_PRINTS } from '@/lib/refunds';

const [POST, UNPOST] = ['refund-posting:update', 'refund-unposting:update'];
const isFree = ({ state, locked }) => state === 'posted' && !locked;
const BACK = 'Its ledger entries are cancelled by reversals, so the customer owes the money again.';
const actionsOf = (right) => ({
  post: { label: 'Post', done: 'posted', icon: CheckCheck, needs: [POST], when: ({ state }) => state === 'draft' },
  unpost: { label: 'Unpost', done: 'unposted', icon: Undo2, needs: [UNPOST], when: isFree, question: `It goes back to a draft. ${BACK}` },
  lock: { label: 'Lock', done: 'locked', icon: Lock, needs: [`${right}:lock`], when: isFree },
  unlock: { label: 'Unlock', done: 'unlocked', icon: LockOpen, needs: [`${right}:unlock`], when: ({ locked }) => locked, question: 'It can then be corrected, unposted or deleted again.' },
  delete: { label: 'Delete', done: 'deleted', icon: Trash2, needs: [`${right}:delete`], when: ({ state }) => state === 'draft', destructive: true, question: 'It keeps its number and history, and can only be viewed afterwards.' },
  deletePosted: { path: 'delete', label: 'Delete', done: 'deleted', icon: Trash2, needs: [`${right}:delete`, UNPOST], when: isFree, destructive: true, question: `It keeps its number and history, and can only be viewed afterwards. ${BACK}` },
});

export function RefundMenu({ refund, trigger }) {
  const { path, api, right } = kindOf(refund);
  const prints = Object.entries(REFUND_PRINTS).map(([layout, label]) => ({ label, icon: Printer, to: `${path}/${refund._id}/print/${layout}` }));
  return <DocumentMenu document={refund} path={api} what="refund" actions={actionsOf(right)} prints={prints} trigger={trigger} />;
}

import { CheckCheck, FileText, Lock, LockOpen, Printer, Trash2, Undo2 } from 'lucide-react';
import { DocumentMenu } from '@/components/DocumentMenu';

const ACTIONS = {
  post: { label: 'Post', done: 'posted', icon: CheckCheck, needs: ['voucher-posting:update'], when: ({ state }) => state === 'draft' },
  unpost: {
    label: 'Unpost', done: 'unposted', icon: Undo2, needs: ['voucher-unposting:update'], when: ({ state, locked }) => state === 'posted' && !locked,
    question: 'It goes back to a draft. Its ledger entry is cancelled by a reversal, and both stay in the history.',
  },
  lock: { label: 'Lock', done: 'locked', icon: Lock, needs: ['journal-vouchers:lock'], when: ({ state, locked }) => state === 'posted' && !locked },
  unlock: { label: 'Unlock', done: 'unlocked', icon: LockOpen, needs: ['journal-vouchers:unlock'], when: ({ locked }) => locked, question: 'It can then be corrected, unposted or deleted again.' },
  delete: {
    label: 'Delete', done: 'deleted', icon: Trash2, needs: ['journal-vouchers:delete'], when: ({ state, locked }) => state === 'draft' && !locked, destructive: true,
    question: 'It keeps its number and history, and can only be viewed afterwards.',
  },
  // Deleting a posted voucher cancels its entry, so it needs both rights.
  deletePosted: {
    path: 'delete', label: 'Delete', done: 'deleted', icon: Trash2, needs: ['journal-vouchers:delete', 'voucher-unposting:update'], when: ({ state, locked }) => state === 'posted' && !locked, destructive: true,
    question: 'It keeps its number and history, and can only be viewed afterwards. Its ledger entry is cancelled by a reversal.',
  },
};

export function VoucherMenu({ voucher, trigger }) {
  const print = (label, icon, layout) => ({ label, icon, to: `/journal-vouchers/${voucher._id}/print/${layout}` });
  return <DocumentMenu document={voucher} path="/vouchers" what="voucher" actions={ACTIONS} prints={[print('Voucher report', Printer, 'report'), print('Voucher default', FileText, 'default')]} trigger={trigger} />;
}

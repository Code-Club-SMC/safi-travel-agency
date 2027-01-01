import { Ban, CheckCheck, FileText, Landmark, Lock, LockOpen, Printer, ReceiptText, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { DocumentMenu } from '@/components/DocumentMenu';
import { today } from '@/lib/format';
import { CHEQUE_STATUSES, receiptPage } from '@/lib/receipts';

const isFree = ({ state, locked }) => state === 'posted' && !locked;
function actionsOf(page) {
  const own = (action) => `${page}:${action}`;
  const [POST, UNPOST] = ['receipt-posting:update', 'receipt-unposting:update'];
  return {
    post: { label: 'Post', done: 'posted', icon: CheckCheck, needs: [POST], when: ({ state }) => state === 'draft' },
    clear: {
      label: 'Cheque status', confirm: 'Save status', done: 'has a new cheque status', icon: Landmark, needs: [own('update')], when: ({ state, chequeStatus }) => state === 'posted' && Boolean(chequeStatus), optionalReason: true,
      question: 'Mark it as cleared once you see it on the bank statement. Its amount and dates are then fixed. Going back from cleared needs a reason.',
      fields: ({ chequeStatus }) => [
        { name: 'status', label: 'Cheque status', required: true, first: chequeStatus, options: CHEQUE_STATUSES.map((status) => ({ value: status, label: status })) },
        { name: 'date', label: 'Cleared on', type: 'date', first: today(), hint: 'The date on the bank statement. Used only for Cleared.' },
      ],
    },
    clearSecond: {
      path: 'clear', body: { second: true }, label: 'Status at the receiving bank', confirm: 'Save status', done: 'has a new status at the receiving bank', icon: Landmark, needs: [own('update')], when: ({ state, purpose, chequeStatus }) => state === 'posted' && purpose === 'transfer' && Boolean(chequeStatus), optionalReason: true,
      question: 'Mark it as cleared once you see the money on the statement of the account that receives it. The amount and dates are then fixed. Going back from cleared needs a reason.',
      fields: ({ targetClearedOn }) => [
        { name: 'status', label: 'Status', required: true, first: targetClearedOn ? 'Cleared' : 'Processing', options: ['Cleared', 'Processing'].map((status) => ({ value: status, label: status })) },
        { name: 'date', label: 'Cleared on', type: 'date', first: today(), hint: 'The date on the bank statement. Used only for Cleared.' },
      ],
    },
    bounce: {
      label: 'Cheque bounced', confirm: 'Mark as bounced', done: 'marked as bounced', icon: Ban, needs: [own('update'), UNPOST], when: ({ state, chequeNumber }) => state === 'posted' && Boolean(chequeNumber), destructive: true,
      question: 'The money is taken back from the day the bank returned the cheque, and the invoices it settled are due again. Bank fees are a receipt of their own.',
      fields: () => [{ name: 'date', label: 'Returned on', type: 'date', required: true, first: today() }],
    },
    'undo-bounce': { label: 'Undo bounce', done: 'is a draft again', icon: RotateCcw, needs: [own('update'), UNPOST], when: ({ state }) => state === 'bounced', question: 'It goes back to a draft with the same invoices, and can be posted again.' },
    unpost: { label: 'Unpost', done: 'unposted', icon: Undo2, needs: [UNPOST], when: isFree, question: 'It goes back to a draft. Its ledger entry is cancelled by a reversal, and the invoices it settled are due again.' },
    lock: { label: 'Lock', done: 'locked', icon: Lock, needs: [own('lock')], when: isFree },
    unlock: { label: 'Unlock', done: 'unlocked', icon: LockOpen, needs: [own('unlock')], when: ({ locked }) => locked, question: 'It can then be corrected, unposted or deleted again.' },
    delete: { label: 'Delete', done: 'deleted', icon: Trash2, needs: [own('delete')], when: ({ state }) => state === 'draft', destructive: true, question: 'It keeps its number and history, and can only be viewed afterwards.' },
    deletePosted: {
      path: 'delete', label: 'Delete', done: 'deleted', icon: Trash2, needs: [own('delete'), UNPOST], when: isFree, destructive: true,
      question: 'It keeps its number and history, and can only be viewed afterwards. Its ledger entry is cancelled by a reversal, and the invoices it settled are due again.',
    },
  };
}

export function ReceiptMenu({ receipt, trigger }) {
  const { name } = receiptPage(receipt.purpose);
  const print = (label, icon, layout) => ({ label, icon, to: `/${name}/${receipt._id}/print/${layout}` });
  return (
    <DocumentMenu
      document={receipt}
      path="/receipts"
      what="receipt"
      actions={actionsOf(name)}
      prints={[print('Voucher report', Printer, 'report'), print('Voucher default', FileText, 'default'), ...(name === 'customer-receipts' ? [print('Thermal print', ReceiptText, 'thermal')] : [])]}
      trigger={trigger}
    />
  );
}

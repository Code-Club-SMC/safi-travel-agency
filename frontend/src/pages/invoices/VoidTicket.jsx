import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CheckField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useSave } from '@/hooks/useSave';
import { today } from '@/lib/format';
import { parseAmount } from '@/lib/money';

// Cancels one ticket of a posted invoice, with what the customer pays for it and what the supplier charges.
export const VoidTicket = ({ invoice, booking, onClose }) => (
  <Dialog open={Boolean(booking)} onOpenChange={(open) => !open && onClose()}>
    <DialogContent>{booking && <Form {...{ invoice, booking, onClose }} />}</DialogContent>
  </Dialog>
);

function Form({ invoice, booking, onClose }) {
  const { data: ledger } = useLedger();
  const form = useForm({ date: today(), customer: '', supplier: '', own: false, reason: '' });
  const save = useSave({ success: `Ticket ${booking.number} voided`, refresh: VOUCHER_REFRESH, form, onDone: onClose });
  const { values } = form;
  const currency = { customer: invoice.currency, supplier: ledger.accounts.find((one) => one._id === booking.supplier.account)?.currency ?? ledger.currency };
  const precisionOf = (code) => ledger.currencies.find((one) => one.code === code)?.precision ?? 2;
  function submit(event) {
    event.preventDefault();
    const problems = missing(values, { date: 'Date of the void' });
    const amounts = Object.fromEntries(['customer', 'supplier'].map((side) => {
      const amount = values[side] ? parseAmount(values[side], precisionOf(currency[side])) : 0;
      if (amount === null) problems[side] = 'Enter an amount like 1,500.50, or leave it empty.';
      return [side, amount];
    }));
    if (!values.reason.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    if (Object.keys(problems).length) form.fail(problems);
    else save.mutate({ path: `/invoices/${invoice._id}/void`, method: 'POST', body: { ...values, ...amounts, version: invoice.__v, booking: booking._id } });
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Void ticket {booking.number}?</DialogTitle>
        <DialogDescription>The ticket stops counting from this date, and a reversal cancels its ledger entry. Money that settled it stays on the account of the customer.</DialogDescription>
      </DialogHeader>
      <TextField form={form} name="date" label="Date of the void" type="date" required />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField form={form} name="customer" label={`Customer charge, ${currency.customer}`} inputMode="decimal" />
        <TextField form={form} name="supplier" label={`Supplier charge, ${currency.supplier}`} inputMode="decimal" disabled={Boolean(booking.block)} />
      </div>
      <CheckField label="We cancelled it ourselves" checked={values.own} onChange={(on) => form.set('own', on)} />
      <TextField form={form} name="reason" label="Reason" required maxLength={200} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={save.isPending}>Void ticket</Button>
      </DialogFooter>
    </form>
  );
}

export function UndoVoid({ invoice, booking, onClose }) {
  const save = useSave({ success: 'The void is taken back', refresh: VOUCHER_REFRESH, onDone: onClose });
  return (
    <ConfirmDialog
      open={Boolean(booking)} onClose={onClose} title={`Take the void of ${booking?.number ?? 'this ticket'} back?`} description="The ticket counts again, and the void charge is cancelled by a reversal." confirmLabel="Take back" destructive={false} reason="required" pending={save.isPending}
      onConfirm={(reason) => save.mutate({ path: `/invoices/${invoice._id}/undo-void`, method: 'POST', body: { version: invoice.__v, booking: booking._id, reason } })}
    />
  );
}

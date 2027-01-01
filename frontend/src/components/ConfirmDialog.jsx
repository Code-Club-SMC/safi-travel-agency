import { SelectField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';

// `reason` is 'required' or 'optional' when the dialog also asks why. `fields` are more questions: { name, label, required, options, first, ...input }.
// `onConfirm` receives the reason and the other answers.
export function ConfirmDialog({ open, onClose, ...content }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent><Content onClose={onClose} {...content} /></DialogContent>
    </Dialog>
  );
}

function Content({ onClose, title, description, confirmLabel, onConfirm, pending, reason, fields = [], destructive = true }) {
  const form = useForm({ reason: '', ...Object.fromEntries(fields.map(({ name, first = '' }) => [name, first])) });
  function confirm(event) {
    event.preventDefault();
    const { reason: text, ...answers } = form.values;
    const problems = missing(form.values, Object.fromEntries(fields.filter((field) => field.required).map(({ name, label }) => [name, label])));
    if (reason === 'required' && !text.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    if (Object.keys(problems).length) form.fail(problems);
    else onConfirm(text.trim(), answers);
  }
  return (
    <form noValidate onSubmit={confirm} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="leading-snug">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {fields.map(({ first: _first, ...field }) => (field.options ? <SelectField key={field.name} form={form} {...field} /> : <TextField key={field.name} form={form} {...field} />))}
      {reason && <TextField form={form} name="reason" label="Reason" required={reason === 'required'} maxLength={200} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={pending}>{confirmLabel}</Button>
      </DialogFooter>
    </form>
  );
}

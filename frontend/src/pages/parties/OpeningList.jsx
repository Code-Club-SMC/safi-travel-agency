import { Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { SelectField, TextField } from '@/components/Fields';
import { RecordForm } from '@/components/RecordForm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { formatDate } from '@/lib/format';
import { formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';
import { withCompanyAmount } from '@/lib/openings';
import { isOwedToUs, OWED_SIDES, showForeign, standing, typeOf } from '@/lib/parties';

const ownAmount = (item) => item.foreignAmount ?? item.amount; // in the currency of the account
const signed = (kind, item, amount) => (isOwedToUs(kind, item.type) ? amount : -amount);

// The opening invoices of a customer or supplier, and the part of the total that is not in the list.
export function OpeningList({ kind, items, onChange, branches, allBranches, currency, companyCurrency, categories, openingDate, error }) {
  const can = useCan();
  const money = useMoney();
  const [dialog, setDialog] = useState(null); // { form: 'invoice' or 'unlisted', item, opened }
  const [open, setOpen] = useState(false);
  const show = currency.isForeign ? showForeign(currency) : money;
  const right = (action) => can(`${kind}-openings:${action}`);
  const branchName = (id) => allBranches.find((branch) => branch._id === id)?.name;
  const edit = (form, item) => { setDialog({ form, item, opened: Date.now() }); setOpen(true); };
  const replace = (old, item) => { onChange(old ? items.map((one) => (one === old ? item : one)) : [...items, item]); setOpen(false); };

  const typeWords = (type) => `${type}, ${isOwedToUs(kind, type) ? 'they owe us' : 'we owe them'}`;
  const invoiceFields = [
    { name: 'invoiceDate', label: 'Invoice date', type: 'date', required: true, max: openingDate, check: (date) => date > openingDate && `Enter ${formatDate(openingDate)} or an earlier date. Later invoices are entered as normal documents.` },
    { name: 'invoiceNumber', label: 'Invoice no.', required: true, maxLength: 50 },
    { name: currency.isForeign ? 'foreignAmount' : 'amount', label: currency.isForeign ? `Amount in ${currency.code}` : 'Amount', type: 'amount', precision: currency.isForeign ? currency.precision : 2, required: true, check: (text) => !/[1-9]/.test(text) && 'Enter an amount above zero.' },
    ...(currency.isForeign ? [{ name: 'rate', label: `Exchange rate to ${companyCurrency}`, type: 'rate', required: true }] : []),
    { name: 'type', label: 'Invoice type', type: 'select', required: true, options: ['Invoice', 'Refund'].map((value) => ({ value, label: typeWords(value) })) },
    ...(kind === 'customer' ? [{ name: 'bookingCategory', label: 'Booking category', type: 'select', emptyLabel: 'None', options: categories.map(({ _id, name }) => ({ value: _id, label: name })) }] : []),
    ...(branches.length > 1 || dialog?.item ? [{ name: 'branch', label: 'Branch', type: 'select', required: true, options: branches.map(({ _id, name }) => ({ value: _id, label: name })) }] : []),
    { name: 'description', label: 'Description', maxLength: 200, className: 'sm:col-span-2' },
  ];
  function saveInvoice(values) {
    const amounts = withCompanyAmount(currency.isForeign ? values.foreignAmount : values.amount, values.rate ?? null, currency);
    replace(dialog.item, { _id: '', form: 'invoice', locked: false, branch: branches[0]._id, bookingCategory: '', ...dialog.item, ...values, ...amounts });
  }

  const columns = [
    { label: 'Invoice date', value: (item) => formatDate(item.invoiceDate) },
    { label: 'Invoice no.', value: (item) => (item.form === 'unlisted' ? <span className="font-medium">Unlisted balance</span> : item.invoiceNumber) },
    { label: 'Description', value: (item) => item.description },
    {
      label: 'Amount',
      className: 'text-right whitespace-nowrap',
      value: (item) => <>{show(ownAmount(item))}{currency.isForeign && <span className="block text-muted-foreground">{companyCurrency} {money(item.amount)} at {rateText(item.rate)}</span>}</>,
    },
    { label: 'Invoice type', value: (item) => (item.form === 'unlisted' ? (isOwedToUs(kind, item.type) ? 'They owe us' : 'We owe them') : typeWords(item.type)) },
    ...(kind === 'customer' ? [{ label: 'Booking category', value: (item) => categories.find((category) => category._id === item.bookingCategory)?.name }] : []),
    ...(allBranches.length > 1 ? [{ label: 'Branch', value: (item) => branchName(item.branch) }] : []),
    {
      label: 'Actions',
      className: 'py-1',
      value: (item) => {
        const name = item.form === 'unlisted' ? 'the unlisted balance' : `${item.type} ${item.invoiceNumber}`;
        return (
          <div className="-ml-2 flex">
            {(item._id === '' || right('update')) && <Button type="button" variant="ghost" size="icon-sm" disabled={item.locked} aria-label={`Edit ${name}`} onClick={() => edit(item.form, item)}><Pencil className="text-primary" /></Button>}
            {(item._id === '' || right('delete')) && <Button type="button" variant="ghost" size="icon-sm" disabled={item.locked} aria-label={`Remove ${name}`} onClick={() => onChange(items.filter((one) => one !== item))}><Trash2 className="text-destructive" /></Button>}
            {right(item.locked ? 'unlock' : 'lock') && <LockButton locked={item.locked} name={name} onChange={(locked) => replace(item, { ...item, locked })} />}
          </div>
        );
      },
    },
  ];
  const total = items.reduce((sum, item) => sum + signed(kind, item, ownAmount(item)), 0);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-base font-semibold text-navy">Total opening balance: {standing(total, show)}</p>
        {right('create') && branches.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!items.some((item) => item.form === 'invoice')} onClick={() => edit('unlisted', null)}>Set opening balance</Button>
            <Button type="button" variant="secondary" onClick={() => edit('invoice', null)}><Plus /> Add opening invoice</Button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      <DataTable caption="Opening invoices" rows={items} rowKey={(item) => item._id || `new ${items.indexOf(item)}`} columns={columns} empty="There are no opening invoices yet." />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {dialog?.form === 'invoice' && <RecordForm key={dialog.opened} title="opening invoice" note="An invoice or refund from before the go-live date that is still open." fields={invoiceFields} record={dialog.item} onSave={saveInvoice} onClose={() => setOpen(false)} />}
          {dialog?.form === 'unlisted' && <TotalForm key={dialog.opened} {...{ kind, items, branches, currency, companyCurrency, show }} item={dialog.item} onSave={(next) => { onChange(next); setOpen(false); }} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const LockButton = ({ locked, name, onChange }) => (
  <Button type="button" variant="ghost" size="icon-sm" aria-label={`${locked ? 'Unlock' : 'Lock'} ${name}`} title={locked ? 'Locked. Click to unlock.' : 'Not locked. Click to lock.'} onClick={() => onChange(!locked)}>
    {locked ? <Lock className="text-navy" /> : <LockOpen className="text-muted-foreground" />}
  </Button>
);

// The total is typed, and the part that the list lacks becomes one row of its own.
function TotalForm({ kind, items, item, branches, currency, companyCurrency, show, onSave, onClose }) {
  const listedIn = (branch) => items.filter((one) => one.branch === branch && one.form === 'invoice').reduce((sum, one) => sum + signed(kind, one, ownAmount(one)), 0);
  const unlistedIn = (branch) => items.find((one) => one.branch === branch && one.form === 'unlisted');
  const start = item?.branch ?? branches.find((branch) => listedIn(branch._id))?._id ?? branches[0]._id;
  const before = item ?? unlistedIn(start);
  const whole = listedIn(start) + (before ? signed(kind, before, ownAmount(before)) : 0);
  const form = useForm({ branch: start, side: whole < 0 ? 'credit' : 'debit', total: whole ? formatAmount(Math.abs(whole), 0, currency.precision) : '', rate: rateText(before?.rate) });
  const { values } = form;
  const amount = parseAmount(values.total, currency.precision);
  const listed = listedIn(values.branch);
  const difference = amount === null ? null : (values.side === 'debit' ? amount : -amount) - listed;

  function submit(event) {
    event.preventDefault();
    event.stopPropagation(); // the form around this dialog must not submit too
    const problems = missing(values, { total: 'Total opening balance', ...(currency.isForeign && difference !== 0 && { rate: 'Exchange rate' }) });
    if (!problems.total && !amount) problems.total = 'Enter an amount above zero.';
    else if (!problems.total && difference && Math.sign(difference) !== (values.side === 'debit' ? 1 : -1)) problems.total = `The invoices in the list already come to more: ${standing(listed, show)}. Correct the total, or remove an invoice.`;
    if (!problems.rate && currency.isForeign && difference !== 0 && !parseRate(values.rate)) problems.rate = 'Enter a rate above zero.';
    const old = unlistedIn(values.branch);
    if (old?.locked) problems.total = 'The unlisted balance is locked. Unlock it first.';
    if (Object.keys(problems).length) return form.fail(problems);
    const others = items.filter((one) => one !== old);
    if (!difference) return onSave(others);
    const amounts = withCompanyAmount(Math.abs(difference), currency.isForeign ? parseRate(values.rate) : null, currency);
    const row = { _id: '', invoiceDate: '', invoiceNumber: '', description: '', bookingCategory: '', locked: false, ...old, form: 'unlisted', branch: values.branch, type: typeOf(kind, difference > 0), ...amounts };
    return onSave(old ? items.map((one) => (one === old ? row : one)) : [...others, row]);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Set opening balance</DialogTitle>
        <DialogDescription>Enter the whole balance. What the listed invoices do not explain is kept as one unlisted balance.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-5 sm:grid-cols-2">
        {branches.length > 1 && <SelectField form={form} name="branch" label="Branch" required options={branches.map(({ _id, name }) => ({ value: _id, label: name }))} className="sm:col-span-2" />}
        <TextField form={form} name="total" label={`Total opening balance${currency.isForeign ? ` in ${currency.code}` : ''}`} required inputMode="decimal" />
        <SelectField form={form} name="side" label="Who owes" required options={OWED_SIDES} />
        {currency.isForeign && <TextField form={form} name="rate" label={`Exchange rate to ${companyCurrency}`} required inputMode="decimal" hint="Only for the unlisted part." />}
      </div>
      <dl className="grid max-w-md grid-cols-2 gap-y-1 border-y py-3 text-sm">
        <dt>Invoices in the list</dt><dd className="text-right">{standing(listed, show)}</dd>
        <dt className="font-semibold text-navy">Unlisted balance</dt><dd className="text-right font-semibold text-navy">{difference === null ? '' : difference ? standing(difference, show) : 'None'}</dd>
      </dl>
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit">Set opening balance</Button>
      </DialogFooter>
    </form>
  );
}

import { AccountField, SearchField } from '@/components/AccountField';
import { CheckField, ReasonField, SelectField, TextField, TicksField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useSave } from '@/hooks/useSave';
import { formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';

// How the value of each type of field becomes text for the form, and goes back to the server.
const TYPES = {
  whole: { toText: (value) => String(value ?? ''), toValue: Number, problem: (text) => !/^\d{1,9}$/.test(text.trim()) && 'Enter a whole number.' },
  amount: {
    toText: (value, { precision }) => (value === '' ? '' : formatAmount(value, 0, precision)),
    toValue: (text, { precision }) => parseAmount(text, precision),
    problem: (text, { precision }) => parseAmount(text, precision) === null && 'Enter an amount, like 1,500.50.',
  },
  rate: { toText: rateText, toValue: parseRate, problem: (text) => !parseRate(text) && 'Enter a number above zero, with at most 6 decimals.' },
};

// The form of a small record, inside a dialog.
// `fields` is a list of { name, label, required, type, first, fixed, check(value), ...input }, where type is empty for text,
// or 'select', 'search', 'account', 'tick', 'ticks', 'date', 'whole', 'amount' (with a `precision` when it is not 2) or 'rate'. `fixed` fields cannot change after saving.
// With `onSave` the record is a part of a larger form: it gets the values, and nothing goes to the server yet.
export function RecordForm({ title, path, fields, record, refresh = [], note, readOnly, needsReason, onSave, onClose }) {
  const start = (field) => {
    const { name, type, first = { tick: false, ticks: [] }[type] ?? '' } = field;
    const value = record?.[name] ?? (record ? '' : first);
    return TYPES[type]?.toText(value, field) ?? value?._id ?? value;
  };
  const form = useForm({ reason: '', ...Object.fromEntries(fields.map((field) => [field.name, start(field)])) });
  const save = useSave({ success: `${title[0].toUpperCase()}${title.slice(1)} ${record ? 'saved' : 'added'}`, refresh, form, onDone: onClose });

  function submit(event) {
    event.preventDefault();
    event.stopPropagation(); // the form around this dialog must not submit too
    const { values } = form;
    const problems = missing(values, Object.fromEntries(fields.filter((field) => field.required).map((field) => [field.name, field.label])));
    for (const field of fields) {
      const { name, type, check } = field;
      const problem = !problems[name] && values[name] !== '' && (TYPES[type]?.problem(values[name], field) || check?.(values[name], values));
      if (problem) problems[name] = problem;
    }
    if (record && needsReason) Object.assign(problems, missing(values, { reason: 'Reason' }));
    if (Object.keys(problems).length) return form.fail(problems);
    const body = Object.fromEntries(fields.map((field) => [field.name, TYPES[field.type]?.toValue(values[field.name], field) ?? values[field.name]]));
    if (onSave) return onSave(body);
    return save.mutate({ path, method: record ? 'PUT' : 'POST', body: { ...body, reason: values.reason, version: record?.__v } });
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{readOnly ? 'View' : record ? 'Edit' : 'Add'} {title}</DialogTitle>
        <DialogDescription>{note} {!readOnly && 'Fields marked * are required.'}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map(({ type, first: _first, fixed, check: _check, precision: _precision, ...field }) => {
          const props = { form, ...field, disabled: readOnly || (fixed && Boolean(record)) || field.disabled };
          if (type === 'select') return <SelectField key={field.name} {...props} />;
          if (type === 'search') return <SearchField key={field.name} {...props} />;
          if (type === 'ticks') return <TicksField key={field.name} {...props} />;
          if (type === 'account') return <AccountField key={field.name} {...props} />;
          if (type === 'tick') return <CheckField key={field.name} label={field.label} checked={form.values[field.name]} onChange={(on) => form.set(field.name, on)} error={form.errors[field.name]} disabled={props.disabled} className="self-end" />;
          return <TextField key={field.name} {...props} type={type === 'date' ? 'date' : undefined} inputMode={TYPES[type] && 'decimal'} />;
        })}
      </div>
      {record && !readOnly && !onSave && <ReasonField form={form} required={needsReason} />}
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</Button>
        {!readOnly && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : `Save ${title}`}</Button>}
      </DialogFooter>
    </form>
  );
}

import { AccountField, SearchField } from '@/components/AccountField';
import { CheckField, Field, SelectField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useForm } from '@/hooks/useForm';
import { asOptions } from '@/hooks/useLists';
import { EMPTY_SIDE, partyColumn, SIDES } from '@/lib/charges';
import { formatAmount, parseAmount } from '@/lib/money';

const FORMULAS = [{ value: 'PERCENTAGE', label: 'PERCENTAGE, of the main charge' }, { value: 'WHT AIRLINE', label: 'WHT AIRLINE, a percentage of the commission' }];
const PARTS = ['active', 'exclude', 'debit', 'credit', 'value'];

// One side of a row as form values: { 'customer.debit': '…' }. Percentages and amounts both show as typed numbers.
const sideValues = (side, value, precision) => Object.fromEntries(PARTS.map((part) => [`${side}.${part}`, part === 'value' ? (value.value === null ? '' : formatAmount(value.value, 0, precision)) : value[part] ?? '']));

// The dialog of one charge row: which charge, how its amount is worked out, and the accounts of both sides.
// `fields` are the charges to choose from, `template` the rows of the service template, and `refundOf(field)` tells whether a row is stored as a refund.
// For a party the row also says which vendor and ticket type it is for, and `others` are the rows that it may not repeat.
export function ChargeForm({ row, fields, accounts, template, refundOf, ticketType, isTicket, owner, own: foreign, vendors, ticketTypes, others, onSave, onClose }) {
  const isParty = owner === 'party';
  const hasTemplate = owner !== 'template';
  // A percentage has two decimals. A fixed value has those of its currency.
  const precisionOf = (side, formula) => (!formula && foreign?.side === side ? foreign.precision : 2);
  const form = useForm({ field: row?.field ?? '', vendor: row?.vendor ?? '', ticketType: row?.ticketType ?? '', formula: row?.formula ?? '', ...Object.assign({}, ...SIDES.map(({ side }) => sideValues(side, row?.[side] ?? EMPTY_SIDE, precisionOf(side, row?.formula)))) });
  const { values, errors, set } = form;
  const field = fields.find((item) => item._id === values.field);
  const refund = field ? refundOf(field) : false;
  const isOff = (side) => !field?.[side] || (side === 'customer' && values.formula === 'WHT AIRLINE');
  const column = (side) => partyColumn(side, field[side], refund);

  // A new row of a vendor or a party starts as a copy of the template's, so it only needs the parts that differ.
  function choose(name, id) {
    const chosen = fields.find((item) => item._id === id);
    const wantedType = isParty ? values.ticketType : ticketType;
    const copy = hasTemplate && template.find((item) => item.field === id && (!wantedType || (item.ticketType ?? null) === wantedType));
    const turned = copy && refundOf(chosen) && !copy.refund;
    const sides = SIDES.map(({ side }) => {
      const from = copy?.[side] ?? EMPTY_SIDE;
      const start = turned ? { ...from, debit: from.credit, credit: from.debit } : from;
      // A fixed value of the template is in company currency, so it is not copied to a foreign side.
      return sideValues(side, { ...start, ...(!copy?.formula && foreign?.side === side && { value: null }), active: Boolean(chosen[side]) && (side === 'customer' || !chosen.customer || !hasTemplate) });
    });
    form.setValues({ ...values, field: id, formula: copy?.formula ?? '', ...Object.assign({}, ...sides) });
    form.fail({});
  }

  function submit(event) {
    event.preventDefault();
    event.stopPropagation(); // the form around this dialog must not submit too
    if (!field) return form.fail({ field: 'Charge field is required.' });
    const problems = {};
    const saved = { field: field._id, vendor: values.vendor || null, ticketType: isParty ? values.ticketType || null : ticketType, refund, formula: values.formula };
    if (isParty && others.some((other) => other.field === saved.field && (other.vendor ?? null) === saved.vendor && (other.ticketType ?? null) === saved.ticketType)) {
      problems.field = `${field.name} is already set for this ${isTicket ? 'airline and type' : 'vendor'}. Edit that row instead.`;
    }
    for (const { side } of SIDES) {
      const own = (part) => values[`${side}.${part}`];
      saved[side] = EMPTY_SIDE;
      if (isOff(side) || !own('active')) continue;
      const needed = own('exclude') ? ['debit', 'credit'] : [column(side) === 'debit' ? 'credit' : 'debit'];
      for (const part of needed) if (!own(part)) problems[`${side}.${part}`] = 'Choose an account.';
      if (own('exclude') && own('debit') && own('debit') === own('credit')) problems[`${side}.credit`] = 'The debit and credit accounts must be different.';
      const text = own('value').trim();
      const value = text ? parseAmount(text, precisionOf(side, values.formula)) : null;
      if (text && value === null) problems[`${side}.value`] = values.formula ? 'Enter a percentage, like 2.5.' : 'Enter an amount, like 1,500.50.';
      else if (values.formula && value === null) problems[`${side}.value`] = 'Enter a percentage. 0 switches it off.';
      else if (values.formula && value > 10000) problems[`${side}.value`] = 'A percentage can be at most 100.';
      saved[side] = { active: true, exclude: own('exclude') === true, debit: needed.includes('debit') ? own('debit') : null, credit: needed.includes('credit') ? own('credit') : null, value };
    }
    if (!saved.customer.active && !saved.supplier.active) problems.field = 'Activate the customer side or the supplier side below.';
    if (Object.keys(problems).length) return form.fail(problems);
    return onSave(saved);
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{row ? 'Edit' : 'Add'} charge</DialogTitle>
        <DialogDescription>
          {hasTemplate ? 'For each side that you activate, these accounts, the formula and the value replace those of the service template. ' : 'Bookings use these accounts when nothing else is set. '}
          Fields marked * are required.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-5 sm:grid-cols-2">
        {isParty && <SearchField form={form} name="vendor" label={isTicket ? 'Airline' : 'Vendor'} options={asOptions(vendors)} emptyLabel="All" />}
        {isParty && isTicket && <SelectField form={form} name="ticketType" label="Type" emptyLabel="All" options={ticketTypes.map((type) => ({ value: type._id, label: type.name }))} />}
        <SearchField form={{ ...form, set: choose }} name="field" label="Charge field" required disabled={Boolean(row)} options={fields.map(({ _id, name, description }) => ({ _id, code: name, title: description }))} />
        <SelectField form={form} name="formula" label="Formula" emptyLabel="None, staff type the amount" options={FORMULAS.slice(0, isTicket ? 2 : 1)} disabled={['main', 'extraBed'].includes(field?.role)} hint={['main', 'extraBed'].includes(field?.role) ? 'A main charge has no formula.' : undefined} />
      </div>
      <div className="grid items-start gap-x-8 gap-y-5 sm:grid-cols-2">
        {SIDES.map(({ side, title, party }) => {
          const name = (part) => `${side}.${part}`;
          const active = !isOff(side) && values[name('active')] === true;
          const excluded = values[name('exclude')] === true;
          const picker = (part) => (
            field?.[side] && !(active && excluded) && column(side) === part
              ? <Field label={part === 'debit' ? 'Debit' : 'Credit'} required>{(attributes) => <Input {...attributes} value={party} disabled />}</Field>
              : <AccountField form={form} name={name(part)} label={part === 'debit' ? 'Debit' : 'Credit'} required accounts={accounts} disabled={!active} />
          );
          return (
            <fieldset key={side} className="flex min-w-0 flex-col gap-4 border-t pt-3">
              <legend className="pr-3 text-base font-semibold text-navy">{title}</legend>
              <div className="flex flex-wrap gap-x-6">
                <CheckField label="Activated" checked={active} disabled={!field || isOff(side)} onChange={(on) => set(name('active'), on)} />
                <CheckField label={`Exclude ${side}`} checked={active && excluded} disabled={!active || field?.role === 'main'} onChange={(on) => set(name('exclude'), on)} />
              </div>
              {field && isOff(side) && <p className="text-sm text-muted-foreground">{field[side] ? 'WHT AIRLINE is worked out from the commission, which only the supplier side has.' : `${field.name} has no ${side} side.`}</p>}
              {active && excluded && <p className="text-sm text-muted-foreground">It posts to these two accounts and is left out of the {side}&apos;s total.</p>}
              {!(field && isOff(side)) && (
                <>
                  {picker('debit')}
                  {picker('credit')}
                  <TextField form={form} name={name('value')} label={values.formula ? 'Value in %' : foreign ? `Value in ${foreign.side === side ? foreign.code : 'company currency'}` : 'Value'} required={Boolean(values.formula) && active} disabled={!active} inputMode="decimal" hint={values.formula ? undefined : 'The amount a booking starts with. Staff can change it.'} />
                </>
              )}
            </fieldset>
          );
        })}
      </div>
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit">{row ? 'Update charge' : 'Add charge'}</Button>
      </DialogFooter>
      {errors.charges && <p role="alert" className="text-sm text-destructive">{errors.charges}</p>}
    </form>
  );
}

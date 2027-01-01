import { SearchField } from '@/components/AccountField';
import { CheckField, TextField, TicksField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/useDebounced';
import { useForm } from '@/hooks/useForm';
import { useRefundPrices } from '@/hooks/usePrices';
import { optionsOf, sectorText } from '@/lib/invoices';
import { formatAmount } from '@/lib/money';
import { rowBody, travellersOf } from '@/lib/refunds';
import { describeService } from '@/lib/serviceForms';
import { cn } from '@/lib/utils';

const SIDES = ['customer', 'supplier'];
const th = 'px-2 py-1.5 font-semibold whitespace-nowrap';
const input = 'h-8 min-w-24 rounded-sm px-2 text-right text-sm';

// What is given back of one booking, in a dialog over the refund. `booking` comes from the sale, and `row` is what the form holds.
export function RefundRow({ row, booking, sale, options, company, digits, except, onSave, onClose }) {
  const form = useForm(row);
  const { values, errors } = form;
  const held = useDebounced(values);
  const [{ data: price, error: priceError, isFetching }] = useRefundPrices([held], () => digits, except);
  const isBlock = Boolean(booking.block);
  const { refundTicketNumber: mayNumber, refundSupplier: mayParty } = options.rules;
  const currency = { customer: sale.customer.currency, supplier: isBlock ? company : booking.currency };
  const show = (amount, side) => formatAmount(amount ?? 0, 0, digits[side]);
  const travellers = travellersOf(booking, sale.passengers);
  const charges = price?.charges ?? booking.charges;

  function setAmount(key, side, text) {
    const { [side]: _old, ...own } = values.amounts[key] ?? {};
    form.set('amounts', { ...values.amounts, [key]: text === '' ? own : { ...own, [side]: text } });
  }
  function submit(event) {
    event.preventDefault();
    event.stopPropagation(); // the refund around this dialog must not submit too
    const problems = {};
    rowBody(values, digits, problems);
    if (travellers.length && !values.people.length) problems.people = 'Choose at least one passenger.';
    if (Object.keys(problems).length) form.fail(problems);
    else if (!priceError || isFetching || held !== values) onSave(values);
  }
  const cell = (key, name, side, { value, grey, onChange, disabled }) => {
    const problem = errors[key];
    return <Input inputMode="decimal" aria-label={`${name}, ${side}`} aria-invalid={Boolean(problem)} title={problem} disabled={disabled} value={value ?? grey} onChange={(event) => onChange(event.target.value)} onFocus={(event) => event.target.select()} className={cn(input, value === undefined && 'text-muted-foreground')} />;
  };
  const problems = Object.entries(errors).filter(([name]) => name.startsWith('amounts.') || name.startsWith('cc.')).map(([, message]) => message);
  return (
    <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-6">
      <DialogHeader>
        <DialogTitle>Refund {booking.name}</DialogTitle>
        <DialogDescription>{[travellers.map((pax) => pax.name).join(', '), booking.service === 'Ticket' ? sectorText(booking) : describeService(booking)].filter(Boolean).join('. ')}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {booking.service === 'Ticket' && <TextField form={form} name="number" label="Ticket number" required maxLength={20} disabled={!mayNumber} />}
        <SearchField form={form} name="supplier" label="Supplier" required disabled={!mayParty || isBlock} options={optionsOf([...options.suppliers.filter((one) => one.currency === booking.currency && one._id !== booking.supplier._id), booking.supplier])} />
        <SearchField form={form} name="vendor" label="Vendor" required disabled={!mayParty || isBlock} options={optionsOf([...options.services[booking.service].vendors.filter((one) => one._id !== booking.vendor._id), booking.vendor])} />
        {SIDES.filter((side) => currency[side] !== company).map((side) => <TextField key={side} form={form} name={`${side}Rate`} label={`${side === 'customer' ? 'Customer' : 'Supplier'} exchange rate`} required inputMode="decimal" hint={`${company} for 1 ${currency[side]}. It starts with the rate of the sale.`} />)}
        <TextField form={form} name="remarks" label="Remarks" maxLength={500} className="sm:col-span-2" />
      </div>
      {travellers.length > 1 && <TicksField form={form} name="people" label="Who gets a refund" options={travellers.map((pax) => ({ value: pax._id, label: `${pax.name} (${pax.type})` }))} />}
      {isBlock && <CheckField label="The seat can be sold again" checked={values.seatFree} onChange={(on) => form.set('seatFree', on)} />}

      <section className="min-w-0" aria-busy={isFetching}>
        <h3 className="font-semibold text-navy">Charges</h3>
        <p className="mb-2 text-sm text-muted-foreground">Grey amounts give back everything that is left. Type over one to give back less, or empty it to get it back.</p>
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-navy"><th scope="col" /><th scope="colgroup" colSpan={3} className={cn(th, 'text-center')}>Customer ({currency.customer})</th><th scope="colgroup" colSpan={3} className={cn(th, 'border-l text-center')}>Supplier ({currency.supplier})</th></tr>
              <tr className="border-b-2 border-navy text-navy"><th scope="col" className={cn(th, 'text-left')}>Field</th>{SIDES.flatMap((side) => ['Sold', 'Left', 'Refund'].map((label, index) => <th key={`${side} ${label}`} scope="col" className={cn(th, 'text-right', side === 'supplier' && !index && 'border-l')}>{label}</th>))}</tr>
            </thead>
            <tbody>
              {charges.map((charge) => (
                <tr key={charge.key} className="border-b">
                  <th scope="row" className="px-2 text-left font-normal">{charge.name}{SIDES.some((side) => charge[side]?.effect === 'less') && <span className="text-muted-foreground"> (less)</span>}</th>
                  {SIDES.map((side) => {
                    const own = charge[side];
                    const edge = side === 'supplier' ? 'border-l' : '';
                    if (!own) return <td key={side} colSpan={3} className={cn('bg-muted', edge)} />;
                    return [
                      <td key={`${side} sold`} className={cn('px-2 text-right', edge)}>{show(own.sold, side)}</td>, <td key={`${side} left`} className="px-2 text-right">{show(own.left, side)}</td>,
                      <td key={`${side} refund`} className="w-32 p-1">{cell(`amounts.${charge.key}.${side}`, charge.name, side, { value: values.amounts[charge.key]?.[side], grey: own.amount === undefined ? '' : show(own.amount, side), onChange: (text) => setAmount(charge.key, side, text), disabled: isBlock && side === 'supplier' })}</td>,
                    ];
                  })}
                </tr>
              ))}
              <tr className="border-b">
                <th scope="row" className="px-2 text-left font-normal">CC, kept back <span className="text-muted-foreground">(less)</span></th>
                {SIDES.map((side) => <td key={side} colSpan={3} className={cn('p-1', side === 'supplier' && 'border-l')}><div className="ml-auto w-30">{cell(`cc.${side}`, 'CC, kept back', side, { value: values.cc[side], onChange: (text) => form.set('cc', { ...values.cc, [side]: text }), disabled: isBlock && side === 'supplier' })}</div></td>)}
              </tr>
              <tr className="font-semibold">
                <th scope="row" className="px-2 py-2 text-left">Given back</th>
                {SIDES.map((side) => <td key={side} colSpan={3} className={cn('px-3 text-right', side === 'supplier' && 'border-l')}>{price ? show(price.totals[side].net, side) : '…'}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        {[...new Set(problems)].map((problem) => <p key={problem} role="alert" className="mt-2 text-sm text-destructive">{problem}</p>)}
        {priceError && !problems.length && <p role="alert" className="mt-2 text-sm text-destructive">{priceError.message}</p>}
        {!priceError && price?.warnings.map((warning) => <p key={warning} role="status" className="mt-2 border-l-4 border-signal pl-3 text-sm">{warning}</p>)}
      </section>
      {price?.officer && (
        <TextField
          form={{ ...form, values: { officerAmount: values.officerAmount || formatAmount(price.officer.amount ?? 0) } }} name="officerAmount" label={`Commission that the SPO gives back, in ${company}`} inputMode="decimal" className="max-w-sm"
          hint={`It follows the fare. ${formatAmount(price.officer.left)} of ${formatAmount(price.officer.sold)} is left.`}
        />
      )}
      <DialogFooter className="border-t pt-4 sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit">Keep this refund</Button>
      </DialogFooter>
    </form>
  );
}

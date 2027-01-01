import { Plus, Trash2 } from 'lucide-react';
import { AccountPicker, SearchField } from '@/components/AccountField';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/useDebounced';
import { missing, useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { isReady, usePrices } from '@/hooks/usePrices';
import { asChoices, emptyRoutes, formatTicket, nextTicket, optionsOf, priceBody } from '@/lib/invoices';
import { formatAmount } from '@/lib/money';
import { checkService, SERVICE_FORMS } from '@/lib/serviceForms';
import { cn } from '@/lib/utils';
import { Flights, Paxes, Rates, ServiceDetails } from '@/pages/invoices/ServiceFields';

const REQUIRED = { pax: 'Pax', supplier: 'Supplier', documentType: 'Document type', sector: 'Sector', gds: 'GDS', vendor: 'Airline', ticketType: 'Ticket type', category: 'Category' };
// A message for each field of a booking that is empty or wrong. A quotation can wait for its ticket numbers.
export const checkBooking = (ticket, isQuotation) => (ticket.service !== 'Ticket' ? checkService(ticket) : missing(ticket, { ...REQUIRED, ...(!isQuotation && !ticket.auto && { number: 'Ticket number' }) }));

const cellInput = 'h-8 min-w-0 rounded-sm px-2 text-right text-sm';
const th = 'px-2 py-1.5 font-semibold whitespace-nowrap';

// The form of one ticket, hotel or other service, in a dialog over the invoice. `head` is the invoice, `sidesOf` the answer of useSides, and `others` the prices of the other bookings.
export function BookingEditor({ ticket, head, options, passengers, sidesOf, others, isQuotation, company, onSave, onClose }) {
  const money = useMoney();
  const base = useForm(ticket);
  const { values, errors } = base;
  const isTicket = values.service === 'Ticket';
  const { name: what, rates, isForSeveral } = SERVICE_FORMS[values.service] ?? { name: 'ticket' };
  const block = options.blocks.find((one) => one._id === values.block);
  const form = {
    ...base,
    set(name, value) {
      base.set(name, value);
      if (name === 'block') {
        const chosen = options.blocks.find((one) => one._id === value);
        if (chosen) base.setValues((now) => ({ ...now, supplier: chosen.supplier, vendor: chosen.vendor, pnr: now.pnr || chosen.pnr }));
      }
      // Under Pax an extra bed has no charge, so nothing that was typed for it may stay.
      if (name === 'costing' && value === 'Pax') {
        const bed = options.services.Hotel.fields.find((one) => one.role === 'extraBed')?._id;
        base.setValues((now) => ({ ...now, rates: { customer: { ...now.rates.customer, bed: '' }, supplier: { ...now.rates.supplier, bed: '' } }, amounts: Object.fromEntries(Object.entries(now.amounts).filter(([id]) => id !== bed)) }));
      }
      if (name === 'applyDate' && !value) base.set('expiryDate', '');
      if (isTicket && name === 'number' && !values.vendor) {
        const airline = options.vendors.find((one) => one.digitCode && value.replace(/\D/g, '').startsWith(one.digitCode));
        if (airline) base.set('vendor', airline._id);
      }
    },
  };
  const { currency, digits, rate } = sidesOf(values);
  const held = useDebounced(values);
  const [{ data: price, error: priceError, isFetching }] = usePrices([held], head, sidesOf);
  const ready = isReady(values, head);
  const show = (amount, side) => formatAmount(amount, 0, digits[side]);

  // ---------- The customer's own fields ----------
  const wanted = options.customers.find((one) => one._id === head.customer)?.dynamicFields ?? [];
  const dynamic = wanted.map(({ field, mandatory }) => ({ ...options.dynamicFields.find((one) => one._id === field), mandatory })).filter((field) => field.services?.includes(values.service));
  const valueOf = (field) => values.dynamicFields[field._id] ?? (field.type === 'Combo' ? '' : field.value);

  function submit(event) {
    event.preventDefault();
    event.stopPropagation(); // the invoice around this dialog must not submit too
    const problems = checkBooking(values, isQuotation);
    if (values.block) delete problems.supplier;
    priceBody({ ...values, customerRate: rate.customer, supplierRate: rate.supplier }, digits, problems);
    for (const side of ['customer', 'supplier']) if (currency[side] !== company && !rate[side]) problems[`${side}Rate`] = `Enter what 1 ${currency[side]} is worth in ${company}.`;
    for (const field of dynamic) if (field.mandatory && !String(valueOf(field) ?? '').trim()) problems[`dynamic.${field._id}`] = `${field.name} is required for this customer.`;
    if (isTicket && values.conjunctions.some((one) => !one.number.trim())) problems.conjunctions = 'Every conjunction ticket needs its number. Enter it, or remove the ticket.';
    if (Object.keys(problems).length) return base.fail(problems);
    return onSave({ ...values, number: isTicket ? formatTicket(values.number) : values.number.trim(), supplierRate: rate.supplier, dynamicFields: Object.fromEntries(dynamic.map((field) => [field._id, String(valueOf(field) ?? '')])) });
  }

  const totals = ready ? price?.totals : null;
  const invoiceSum = (side, key) => others.reduce((sum, one) => sum + (one?.totals[side][key] ?? 0), totals?.[side][key] ?? 0);
  return (
    <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-6">
      <DialogHeader>
        <DialogTitle>{ticket.isNew ? 'Add' : 'Edit'} {what}{!ticket.isNew && ` ${ticket.number}`}</DialogTitle>
        <DialogDescription>Fields marked * are required.</DialogDescription>
      </DialogHeader>
      {isTicket
        ? <TicketDetails {...{ form, base, options, passengers, isQuotation, block }} />
        : <ServiceDetails form={form} options={options} passengers={passengers} />}
      {isTicket && <TicketRoutes base={base} options={options} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><BookingRates base={base} currency={currency} rate={rate} company={company} /></div>

      {isForSeveral && <Paxes form={form} passengers={passengers} />}
      {rates && <Rates form={form} price={ready ? price : null} currency={currency} digits={digits} />}
      {ready && price?.warnings?.map((warning) => <p key={warning} role="status" className="border-l-4 border-signal pl-3 text-sm">{warning}</p>)}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <BookingCharges base={base} fields={options.services[values.service].fields} price={ready ? price : null} currency={currency} digits={digits} />
        <div className="flex min-w-0 flex-col gap-6">
          {isTicket && <BookingTaxes base={base} options={options} price={price} currency={currency} company={company} />}
          <section aria-busy={isFetching}>
            <h3 className="mb-2 font-semibold text-navy">Summary</h3>
            {priceError && ready && <p role="alert" className="mb-2 text-sm text-destructive">{priceError.message}</p>}
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b-2 border-navy text-navy"><th scope="col" className={cn(th, 'text-left')}><span className="sr-only">Side</span></th><th scope="col" className={cn(th, 'text-right')}>Gross</th><th scope="col" className={cn(th, 'text-right')}>Net</th></tr></thead>
              <tbody>
                {['customer', 'supplier'].map((side) => <tr key={side} className="border-b"><th scope="row" className="px-2 py-1.5 text-left font-normal">{side === 'customer' ? 'Customer' : 'Supplier'} ({currency[side]})</th><td className="px-2 text-right">{show(totals?.[side].gross ?? 0, side)}</td><td className="px-2 text-right font-semibold">{totals && ticket.saved && totals[side].net !== ticket.saved[side] && <span className="font-normal text-muted-foreground">was {show(ticket.saved[side], side)}, now </span>}{show(totals?.[side].net ?? 0, side)}</td></tr>)}
                <tr className="border-b"><th scope="row" className="px-2 py-1.5 text-left font-normal">Whole invoice, receivable ({company})</th><td /><td className="px-2 text-right font-semibold">{money(invoiceSum('customer', 'companyNet'))}</td></tr>
                <tr className="border-b"><th scope="row" className="px-2 py-1.5 text-left font-normal">Whole invoice, payable ({company})</th><td /><td className="px-2 text-right font-semibold">{money(invoiceSum('supplier', 'companyNet'))}</td></tr>
              </tbody>
            </table>
            {totals && totals.supplier.net === 0 && <CheckField label="The supplier charges nothing for this booking" checked={values.noCost} onChange={(on) => base.set('noCost', on)} className="mt-2" />}
          </section>
          {head.officer && (
            <section>
              <h3 className="mb-2 font-semibold text-navy">Commission of the SPO</h3>
              <div className="grid grid-cols-2 gap-4">
                <TextField form={{ ...base, values: { officerPercent: values.officerPercent || (values.officerAmount ? '' : formatAmount(price?.officer.percent ?? 0)) }, set: (name, text) => { base.set(name, text); base.set('officerAmount', ''); } }} name="officerPercent" label="Percentage of the main charge" inputMode="decimal" />
                <TextField form={{ ...base, values: { officerAmount: values.officerAmount || money(price?.officer.amount ?? 0) }, set: (name, text) => { base.set(name, text); base.set('officerPercent', ''); } }} name="officerAmount" label={`Amount in ${company}`} inputMode="decimal" />
              </div>
            </section>
          )}
          {ticket._id && (price?.kept || values.refresh) && <CheckField label="Use the charge settings of today, not those it was saved with" checked={values.refresh} onChange={(on) => base.set('refresh', on)} />}
        </div>
      </div>

      {values.service === 'Hotel' && <Flights form={form} />}

      {dynamic.length > 0 && (
        <fieldset>
          <legend className="mb-2 font-semibold text-navy">Fields of this customer</legend>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {dynamic.map((field) => {
              const name = `dynamic.${field._id}`;
              const own = { form: { values: { [name]: valueOf(field) }, errors, set: (_name, value) => { base.set(name, value); base.set('dynamicFields', { ...values.dynamicFields, [field._id]: value }); } }, name, label: field.name, required: field.mandatory, disabled: field.locked };
              return field.type === 'Combo'
                ? <SelectField key={field._id} {...own} options={asChoices(field.value.split(',').map((one) => one.trim()).filter(Boolean))} emptyLabel={field.mandatory ? undefined : 'None'} />
                : <TextField key={field._id} {...own} maxLength={200} inputMode={field.type === 'Numeric' ? 'decimal' : undefined} />;
            })}
          </div>
        </fieldset>
      )}

      <DialogFooter className="border-t pt-4 sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit">Save {what}</Button>
      </DialogFooter>
    </form>
  );
}

// ---------- The parts that an opening refund shares ----------
// The table of charges. `price` is the answer of the server, or null while the booking is not ready for one.
export function BookingCharges({ base, fields: own, price, currency, digits }) {
  const { values, errors } = base;
  const show = (amount, side) => formatAmount(amount, 0, digits[side]);
  const chargeOf = (field, side) => price?.charges.find((one) => one.field === field && one.side === side);
  const extra = (price?.charges ?? []).filter((one) => one.field && one.amount && !own.some((field) => field._id === one.field)); // a charge that is off the form now, on an older ticket
  const fields = [...own, ...[...new Set(extra.map((one) => one.field))].map((id) => ({ _id: id, name: extra.find((one) => one.field === id).name, role: extra.find((one) => one.field === id).role, ...Object.fromEntries(['customer', 'supplier'].map((side) => [side, extra.find((one) => one.field === id && one.side === side)?.effect ?? ''])) }))];
  function setAmount(field, key, text) {
    const { [key]: _old, ...own } = values.amounts[field] ?? {};
    const side = key.replace('Percent', '');
    delete own[key === side ? `${side}Percent` : side]; // an amount and a percentage of one side replace each other
    base.set('amounts', { ...values.amounts, [field]: text === '' ? own : { ...own, [key]: text } });
  }
  const amountCell = (field, side, isPercent) => {
    const key = isPercent ? `${side}Percent` : side;
    const charge = chargeOf(field._id, side);
    const typed = values.amounts[field._id]?.[key];
    const isFixed = (side === 'supplier' && values.block) || (field.role === 'extraBed' && values.costing === 'Pax'); // the cost of a seat comes from its block
    if (!field[side] || (isPercent && field.role === 'main')) return <td key={key} className="bg-muted px-2" />;
    const own = isPercent ? (charge?.formula && charge.value ? formatAmount(charge.value) : '') : charge ? show(charge.amount, side) : '';
    const problem = errors[`amounts.${field._id}.${key}`];
    return (
      <td key={key} className="p-1">
        <Input inputMode="decimal" aria-label={`${field.name}, ${side}${isPercent ? ' percentage' : ''}`} aria-invalid={Boolean(problem)} title={problem} disabled={Boolean(isFixed)} value={typed ?? own} onChange={(event) => setAmount(field._id, key, event.target.value)} onFocus={(event) => event.target.select()} className={cn(cellInput, isPercent && 'w-16', typed === undefined && 'text-muted-foreground')} />
      </td>
    );
  };
  const numberProblems = Object.keys(errors).filter((name) => name.startsWith('amounts.')).map((name) => errors[name]);
  return (
    <section className="min-w-0">
      <h3 className="font-semibold text-navy">Charges</h3>
      <p className="mb-2 text-sm text-muted-foreground">Grey amounts come from the charge settings. Type over one to change it, or empty it to get it back.</p>
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr className="border-b-2 border-navy text-navy"><th scope="col" className={cn(th, 'text-left')}>Field</th><th scope="col" className={th}>%</th><th scope="col" className={cn(th, 'text-right')}>Customer ({currency.customer})</th><th scope="col" className={th}>%</th><th scope="col" className={cn(th, 'text-right')}>Supplier ({currency.supplier})</th></tr></thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field._id} className="border-b">
                <th scope="row" className="px-2 text-left font-normal" title={field.description}>{field.name}{[field.customer, field.supplier].includes('less') && <span className="text-muted-foreground"> (less)</span>}</th>
                {amountCell(field, 'customer', true)}{amountCell(field, 'customer')}{amountCell(field, 'supplier', true)}{amountCell(field, 'supplier')}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!price && <p className="mt-2 text-sm text-muted-foreground">{values.service === 'Ticket' ? 'Choose the airline, the supplier and the ticket type to see the charges.' : 'Choose the supplier and the vendor to see the charges.'}</p>}
      {numberProblems.map((problem) => <p key={problem} role="alert" className="mt-2 text-sm text-destructive">{problem}</p>)}
    </section>
  );
}

export function BookingTaxes({ base, options, price, currency, company }) {
  const { values, errors } = base;
  const setTax = (tax, side, text) => base.set('cityTaxes', values.cityTaxes.map((one) => (one.tax === tax ? { ...one, [side]: text } : one)));
  function addTax(id) {
    const tax = options.cityTaxes.find((one) => one._id === id);
    const amount = (side) => (currency[side] === company ? formatAmount(tax.amount) : '');
    base.set('cityTaxes', [...values.cityTaxes, { tax: id, customer: amount('customer'), supplier: values.block ? '0' : amount('supplier') }]);
  }
  return (
    <section>
      <SearchField form={{ values: {}, errors: {}, set: (_name, id) => addTax(id) }} name="cityTax" label="City taxes" placeholder="Add a city tax" options={optionsOf(options.cityTaxes).filter((one) => !values.cityTaxes.some((tax) => tax.tax === one._id))} />
      {values.cityTaxes.length > 0 && (
        <table className="mt-3 w-full border-collapse text-sm">
          <thead><tr className="border-b-2 border-navy text-navy"><th scope="col" className={cn(th, 'text-left')}>Tax</th><th scope="col" className={cn(th, 'text-right')}>Receivable</th><th scope="col" className={cn(th, 'text-right')}>Payable</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>
            {values.cityTaxes.map((one) => {
              const name = options.cityTaxes.find((tax) => tax._id === one.tax)?.name ?? price?.charges.find((charge) => charge.tax === one.tax)?.name ?? 'City tax';
              return (
                <tr key={one.tax} className="border-b">
                  <th scope="row" className="px-2 text-left font-normal">{name}</th>
                  {['customer', 'supplier'].map((side) => <td key={side} className="p-1"><Input inputMode="decimal" aria-label={`${name}, ${side}`} aria-invalid={Boolean(errors[`cityTaxes.${one.tax}.${side}`])} disabled={side === 'supplier' && Boolean(values.block)} value={one[side]} onChange={(event) => setTax(one.tax, side, event.target.value)} className={cellInput} /></td>)}
                  <td><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => base.set('cityTaxes', values.cityTaxes.filter((tax) => tax.tax !== one.tax))}><Trash2 className="text-destructive" /></Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export const BookingRates = ({ base, currency, rate, company }) => [['customer', 'Customer exchange rate'], ['supplier', 'Supplier exchange rate']].map(([side, label]) => {
  const isSame = currency[side] === company;
  return <TextField key={side} form={{ ...base, values: { [`${side}Rate`]: isSame ? '1' : rate[side] } }} name={`${side}Rate`} label={label} required={!isSame} disabled={isSame} inputMode="decimal" hint={isSame ? 'The same currency as the company.' : `${company} for 1 ${currency[side]}`} />;
});

const ROUTE_COLUMNS = [['from', 'Origin', 'w-16', 5], ['to', 'Destination', 'w-16', 5], ['airline', 'Airline', 'w-14', 5], ['flight', 'Flight', 'w-16', 10], ['flightClass', 'Flight class', 'w-28'], ['date', 'Departure date', 'w-34', undefined, 'date'], ['departure', 'Departs', 'w-26', undefined, 'time'], ['arrival', 'Arrives', 'w-26', undefined, 'time'], ['fareBasis', 'Fare basis', 'w-20', 20]];
function Routes({ routes, classes, onChange }) {
  const change = (index, key, value) => onChange(routes.map((route, place) => (place === index ? { ...route, [key]: value } : route)));
  // The next flight usually leaves from where this one lands.
  const land = (index) => { const next = routes[index + 1]; if (routes[index].to && next && !next.from && index === 0) change(1, 'from', routes[0].to); };
  return (
    <>
      <div className="relative overflow-x-auto">
        <table className="border-collapse text-sm">
          <thead><tr className="border-b-2 border-navy text-left text-navy"><th scope="col" className={th}>No.</th>{ROUTE_COLUMNS.map(([key, label]) => <th key={key} scope="col" className={th}>{label}</th>)}</tr></thead>
          <tbody>
            {routes.map((route, index) => (
              <tr key={index} className="border-b">{/* eslint-disable-line react/no-array-index-key -- the rows have no other identity */}
                <td className="px-2 text-muted-foreground">{index + 1}</td>
                {ROUTE_COLUMNS.map(([key, label, width, maxLength, type]) => (
                  <td key={key} className="p-1">
                    {key === 'flightClass'
                      ? <AccountPicker aria-label={`Flight class, route ${index + 1}`} accounts={optionsOf(classes)} value={route.flightClass} onChange={(value) => change(index, key, value)} emptyLabel="None" searchLabel="Search flight classes" searchHint="Type to search" noMatch="No flight class matches." className={cn('h-8 rounded-sm px-2', width)} />
                      : <Input type={type} aria-label={`${label}, route ${index + 1}`} maxLength={maxLength} value={route[key]} onChange={(event) => change(index, key, type ? event.target.value : event.target.value.toUpperCase())} onBlur={key === 'to' ? () => land(index) : undefined} className={cn('h-8 rounded-sm px-2 text-sm', width)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="ghost" size="sm" className="mt-1" disabled={routes.length >= 12} onClick={() => onChange([...routes, ...emptyRoutes(1)])}><Plus /> Add route</Button>
    </>
  );
}

// ---------- The parts that only a ticket has ----------
// `opening` is on a refund of a ticket from before go-live: its passenger is typed, and its group is information only.
export function TicketDetails({ form, base, options, passengers, isQuotation, block, opening }) {
  const { values } = form;
  const airline = options.vendors.find((one) => one._id === values.vendor);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <SelectField form={form} name="ticketType" label="Ticket type" required options={options.ticketTypes.map((one) => ({ value: one._id, label: one.name }))} />
      {opening
        ? <><TextField form={form} name="pax" label="Pax" required maxLength={100} hint="As in the passport." /><SelectField form={form} name="paxType" label="Pax type" required options={asChoices(options.paxTypes)} /></>
        : <SearchField form={form} name="pax" label="Pax" required options={passengers.map(({ _id, name }) => ({ _id, title: name }))} noMatch="Add the passenger on the Passengers step first." />}
      <SearchField form={form} name="supplier" label="Supplier" required options={optionsOf(options.suppliers)} disabled={Boolean(block)} hint={block ? 'From the PNR group.' : undefined} />
      <TextField form={form} name="xo" label="XO no." maxLength={50} />
      <TextField form={form} name="pnr" label="PNR" maxLength={20} />
      <TextField form={form} name="number" label="Ticket number" required={!isQuotation && !values.auto} maxLength={20} disabled={values.auto} placeholder="000-0000-000-000" onBlur={() => values.number && base.set('number', formatTicket(values.number))} />
      {!opening && <CheckField label={airline?.nextTicket ? `Auto number: ${formatTicket(airline.nextTicket)}` : 'Auto number'} checked={values.auto} onChange={(on) => { base.set('auto', on); if (on) base.set('number', ''); }} disabled={!airline?.autoTicket} className="self-end" />}
      <SelectField form={form} name="documentType" label="Document type" required options={asChoices(options.documentTypes)} />
      <SelectField form={form} name="sector" label="Sector" required options={asChoices(options.sectors)} />
      <SelectField form={form} name="gds" label="GDS" required options={options.gds.map((one) => ({ value: one._id, label: one.name }))} />
      <SearchField form={form} name="vendor" label="Airline" required options={optionsOf(options.vendors)} />
      <TextField form={form} name="tourCode" label="Tour code" maxLength={50} />
      <TextField form={form} name="issueDate" label="Issue date" type="date" />
      <SelectField form={form} name="category" label="Category" required options={options.categories.map((one) => ({ value: one._id, label: one.name }))} />
      <SearchField form={form} name="block" label="PNR group" options={options.blocks.map((one) => ({ _id: one._id, code: one.pnr, title: `${one.title}, ${one.free} free` }))} emptyLabel="None" />
      <SelectField form={form} name="status" label="Booking status" options={asChoices(options.statuses)} emptyLabel="None" />
      {!opening && <TextField form={form} name="ownDate" label="Adjustment date" type="date" hint="Leave empty to use the date of the invoice." />}
      <TextField form={form} name="remarks" label="Remarks" maxLength={500} className="sm:col-span-2 lg:col-span-3" />
    </div>
  );
}

export function TicketRoutes({ base, options }) {
  const { values, errors } = base;
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-semibold text-navy">Primary routes</legend>
        <Routes routes={values.routes} classes={options.flightClasses} onChange={(routes) => base.set('routes', routes)} />
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-semibold text-navy">Conjunction tickets</legend>
        {values.conjunctions.map((one, index) => {
          const change = (part) => base.set('conjunctions', values.conjunctions.map((other, place) => (place === index ? { ...other, ...part } : other)));
          return (
            <div key={index} className="mb-4 border-l-2 pl-4">{/* eslint-disable-line react/no-array-index-key -- the rows have no other identity */}
              <div className="mb-3 flex items-end gap-2">
                <TextField form={{ values: one, errors: {}, set: (_name, number) => change({ number }) }} name="number" label={`Ticket no., conjunction ${index + 1}`} required maxLength={20} onBlur={() => change({ number: formatTicket(one.number) })} className="max-w-60" />
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove conjunction ticket ${index + 1}`} onClick={() => base.set('conjunctions', values.conjunctions.filter((_, place) => place !== index))}><Trash2 className="text-destructive" /></Button>
              </div>
              <Routes routes={one.routes} classes={options.flightClasses} onChange={(routes) => change({ routes })} />
            </div>
          );
        })}
        {errors.conjunctions && <p role="alert" className="mb-2 text-sm text-destructive">{errors.conjunctions}</p>}
        <Button type="button" variant="outline" size="sm" disabled={values.conjunctions.length >= 10} onClick={() => base.set('conjunctions', [...values.conjunctions, { number: nextTicket(values.conjunctions.at(-1)?.number ?? values.number), routes: emptyRoutes() }])}><Plus /> Add conjunction ticket</Button>
      </fieldset>
    </>
  );
}

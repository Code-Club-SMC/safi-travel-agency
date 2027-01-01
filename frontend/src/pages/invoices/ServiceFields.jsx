// The parts of the booking form that only hotels, transport, visas, insurance and other services have.
import { Plus, Trash2 } from 'lucide-react';
import { SearchField } from '@/components/AccountField';
import { Field, SelectField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { asChoices, emptyFlight, optionsOf } from '@/lib/invoices';
import { formatAmount } from '@/lib/money';
import { nightsOf, paxOf, SERVICE_FORMS } from '@/lib/serviceForms';
import { cn } from '@/lib/utils';

const th = 'px-2 py-1.5 font-semibold whitespace-nowrap';
const passengerChoices = (passengers) => passengers.map(({ _id, name }) => ({ _id, title: name }));

export function ServiceDetails({ form, options, passengers }) {
  const { values } = form;
  const lists = { ...options, ...options.services[values.service] };
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {SERVICE_FORMS[values.service].fields.map(({ name, label, type, list, required, max, hint, after }) => {
        const own = { form, name, label, required, hint };
        const none = required ? undefined : 'None';
        if (type === 'pax') return <SearchField key={name} {...own} options={passengerChoices(passengers)} noMatch="Add the passenger on the Passengers step first." />;
        if (type === 'search') return <SearchField key={name} {...own} options={optionsOf(lists[list])} emptyLabel={none} />;
        if (type === 'choice') return <SelectField key={name} {...own} options={asChoices(lists[list])} />;
        if (type === 'nights') return <TextField key={name} {...own} form={{ values: { nights: nightsOf(values) }, errors: {} }} required disabled hint="From the two dates." />;
        if (type === 'whole') return <TextField key={name} {...own} inputMode="numeric" maxLength={3} />;
        const isWaiting = after && !values[after];
        return <TextField key={name} {...own} type={type} maxLength={type === 'text' ? max : undefined} disabled={isWaiting} hint={after && !isWaiting ? undefined : hint} className={name === 'remarks' ? 'sm:col-span-2' : undefined} />;
      })}
    </div>
  );
}

export function Paxes({ form, passengers }) {
  const { paxes, service, costing } = form.values;
  const chosen = paxOf({ paxes }, passengers);
  const left = passengers.filter((pax) => !paxes.includes(pax._id));
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold text-navy">Passengers of this {SERVICE_FORMS[service].name}</legend>
      <div className="flex items-end gap-2">
        <SearchField form={{ values: {}, errors: { pax: form.errors.paxes }, set: (_name, id) => form.set('paxes', [...paxes, id]) }} name="pax" label="Add a passenger" required={service === 'Visa' || (service === 'Hotel' && costing !== 'Room')} options={passengerChoices(left)} noMatch="Everybody on this invoice is added." className="flex-1 self-start" />
        <Button type="button" variant="outline" className="mt-5 self-start" disabled={!left.length} onClick={() => form.set('paxes', passengers.map((pax) => pax._id))}>Add all</Button>
      </div>
      {chosen.length > 0 && (
        <table className="mt-3 w-full border-collapse text-sm">
          <thead><tr className="border-b-2 border-navy text-left text-navy"><th scope="col" className={th}>Name</th><th scope="col" className={th}>Pax type</th><th scope="col" className={th}>Passport no.</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>
            {chosen.map((pax) => (
              <tr key={pax._id} className="border-b">
                <td className="px-2">{pax.name}</td><td className="px-2">{pax.type}</td><td className="px-2">{pax.passport}</td>
                <td className="text-right"><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${pax.name}`} onClick={() => form.set('paxes', paxes.filter((id) => id !== pax._id))}><Trash2 className="text-destructive" /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </fieldset>
  );
}

// What staff type for one room, bed or visa. The server multiplies it, and the sum is shown below it.
export function Rates({ form, price, currency, digits }) {
  const { rates, service, costing } = form.values;
  const names = Object.entries(SERVICE_FORMS[service].rates).map(([name, label]) => [name, label, name === 'bed' && costing === 'Pax']);
  const sumOf = (side, role) => {
    const work = price?.worked?.[side]?.[role];
    if (!work?.parts.length) return null;
    const show = (amount) => formatAmount(amount, 0, digits[side]);
    return `${work.parts.map(({ rate, by }) => [show(rate), ...by.map(([times, name]) => `${times} ${times === 1 ? name.replace(/^children$/, 'child').replace(/s$/, '') : name}`)].join(' x ')).join(' + ')} = ${show(work.amount)}`;
  };
  const per = service === 'Visa' ? 'For one passenger of each type.' : { Pax: 'For one passenger, for the whole stay.', Bed: 'For one passenger and one night.', Room: 'For one room and one night.' }[costing];
  return (
    <fieldset>
      <legend className="font-semibold text-navy">Rates</legend>
      <p className="mb-3 text-sm text-muted-foreground">{per} {costing === 'Pax' && 'An extra bed has no charge under Pax. '}The sums fill the charges below.</p>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
        {[['customer', 'Receivable'], ['supplier', 'Payable']].map(([side, title]) => (
          <div key={side} className="min-w-0">
            <h4 className="mb-2 text-sm font-medium">{title} ({currency[side]})</h4>
            <div className={cn('grid gap-4', names.length > 2 ? 'grid-cols-3' : 'grid-cols-2')}>
              {names.map(([name, label, isOff]) => (
                <Field key={name} label={label} error={form.errors[`rates.${side}.${name}`]}>
                  {(attributes) => <Input {...attributes} inputMode="decimal" disabled={isOff} value={rates[side][name]} onChange={(event) => form.set('rates', { ...rates, [side]: { ...rates[side], [name]: event.target.value } })} className="text-right" />}
                </Field>
              ))}
            </div>
            {['main', 'extraBed'].map((role) => sumOf(side, role)).filter(Boolean).map((text) => <p key={text} className="mt-2 text-sm" role="status">{text}</p>)}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

const FLIGHT_COLUMNS = [['sector', 'Sector', 'w-28', 30], ['date', 'Flight date', 'w-34', undefined, 'date'], ['departure', 'ETD', 'w-26', undefined, 'time'], ['arrival', 'ETA', 'w-26', undefined, 'time'], ['flight', 'Flight no.', 'w-24', 20], ['arrivalDate', 'Arrival date', 'w-34', undefined, 'date']];
export function Flights({ form }) {
  const { flights } = form.values;
  const change = (list) => form.set('flights', list);
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold text-navy">Flight details</legend>
      {flights.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="border-collapse text-sm">
            <thead><tr className="border-b-2 border-navy text-left text-navy">{FLIGHT_COLUMNS.map(([name, label]) => <th key={name} scope="col" className={th}>{label}</th>)}<th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {flights.map((flight, index) => (
                <tr key={flight.key} className="border-b">
                  {FLIGHT_COLUMNS.map(([name, label, width, maxLength, type]) => (
                    <td key={name} className="p-1"><Input type={type} aria-label={`${label}, flight ${index + 1}`} maxLength={maxLength} value={flight[name]} onChange={(event) => change(flights.map((one) => (one.key === flight.key ? { ...one, [name]: type ? event.target.value : event.target.value.toUpperCase() } : one)))} className={cn('h-8 rounded-sm px-2 text-sm', width)} /></td>
                  ))}
                  <td><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove flight ${index + 1}`} onClick={() => change(flights.filter((one) => one.key !== flight.key))}><Trash2 className="text-destructive" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button type="button" variant="outline" size="sm" className="mt-2" disabled={flights.length >= 12} onClick={() => change([...flights, emptyFlight()])}><Plus /> Add flight</Button>
    </fieldset>
  );
}

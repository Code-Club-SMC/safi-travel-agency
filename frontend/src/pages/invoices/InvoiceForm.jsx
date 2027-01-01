import { useQuery } from '@tanstack/react-query';
import { Copy, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AccountField, SearchField } from '@/components/AccountField';
import { DataTable } from '@/components/DataTable';
import { ExchangeRates, readRates, useRates } from '@/components/ExchangeRates';
import { ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { RecordForm } from '@/components/RecordForm';
import { StepForm } from '@/components/StepForm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { usePrices, useSides } from '@/hooks/usePrices';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { asChoices, bookingBody, bookingOf, headOf, newId, newService, newTicket, nextTicket, optionsOf, passengerBody } from '@/lib/invoices';
import { parseAmount, parseRate, rateText } from '@/lib/money';
import { paxNames, paxOf, SERVICE_FORMS, SERVICE_NAMES } from '@/lib/serviceForms';
import { BookingEditor, checkBooking } from '@/pages/invoices/BookingEditor';
import { EMPTY_PART, Parts } from '@/pages/receipts/ReceiptForm';

export function InvoiceForm() {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['invoices', id], queryFn: () => api(`/invoices/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const options = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  const title = id ? `Edit ${saved.data?.number ?? 'invoice'}` : 'Add sale invoice';
  const failed = [saved, ledger, options].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !ledger.data || !options.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} {...{ invoice: saved.data, ledger: ledger.data, options: withOld(options.data, saved.data) }} /></Page>;
}

// What an older invoice uses can be off the lists by now, such as a supplier that this user may not choose. It stays, so nothing changes by itself.
function withOld(options, invoice) {
  if (!invoice) return options;
  const add = (key, list) => ({ [key]: [...options[key], ...list.filter((one, index) => one && !options[key].some((other) => other._id === one._id) && list.findIndex((other) => other?._id === one._id) === index)] });
  const { bookings } = invoice;
  return { ...options, ...add('visitTypes', [invoice.visitType]), ...add('suppliers', bookings.map((one) => one.supplier)), ...add('blocks', bookings.map((one) => one.block && { ...one.block, supplier: one.supplier._id, vendor: one.vendor._id, free: 0 })) };
}

function firstValues(invoice, options, ledger, me) {
  const head = headOf(invoice, options, me);
  if (!invoice) {
    const customer = options.customers.find((one) => one._id === options.defaults.customer);
    if (customer) Object.assign(head, { customer: customer._id, printName: customer.name, officer: customer.officer ?? '' });
  }
  const precisionOf = (code) => ledger.currencies.find((item) => item.code === code)?.precision ?? 2;
  const digits = (booking) => ({ customer: precisionOf(invoice.currency), supplier: booking.block ? 2 : precisionOf(options.suppliers.find((one) => one._id === booking.supplier._id)?.currency) });
  return {
    ...head, reason: '', passengers: invoice?.passengers.map((pax) => ({ ...pax, nationality: pax.nationality?._id ?? '' })) ?? [],
    bookings: invoice?.bookings.map((booking) => bookingOf(booking, digits(booking))) ?? [], documents: invoice?.documents.map((one) => ({ ...one, key: newId(), document: one.document._id })) ?? [],
    'receipt.account': '', 'receipt.amount': '', 'receipt.type': '', 'receipt.chequeNumber': '', parts: [EMPTY_PART, { ...EMPTY_PART, mode: 'Bank' }],
  };
}

function Form({ invoice, ledger, options }) {
  const navigate = useNavigate();
  const can = useCan();
  const money = useMoney();
  const { data: me } = useMe();
  const base = useForm(() => firstValues(invoice, options, ledger, me));
  const { values, errors } = base;
  const branch = me.branches.find((item) => item._id === values.branch) ?? invoice.branch;
  const customer = options.customers.find((one) => one._id === values.customer);
  const form = {
    ...base,
    set(name, value) {
      base.set(name, value);
      if (name === 'customer') {
        const chosen = options.customers.find((one) => one._id === value);
        base.setValues((now) => ({ ...now, printName: chosen?.name ?? '', officer: chosen?.officer ?? '', customerRate: '' }));
      }
      if (name === 'mode') base.setValues((now) => ({ ...now, 'receipt.account': '', 'receipt.type': '' }));
    },
  };
  const isPosted = invoice?.state === 'posted';
  const isQuotation = values.type === 'Quotation';
  const canPost = can('invoice-posting:update') && !isQuotation;
  const rates = useRates(values.date);
  const head = { customer: values.customer, officer: values.officer, customerRate: values.customerRate, date: values.date, invoice: invoice?._id, passengers: values.passengers };
  const sidesOf = useSides(head, options, ledger.currency);
  const prices = usePrices(values.bookings, head, sidesOf);
  const isForeign = customer && customer.currency !== ledger.currency;
  const customerRate = values.customerRate || (isForeign ? rateText(rates?.rates[customer.currency]) : '');
  // The server names a booking by its place. One that is not a ticket is on the step of the other services.
  const onStep = (fields) => fields && Object.fromEntries(Object.entries(fields).map(([name, message]) => {
    const [, index] = /^bookings\.(\d+)/.exec(name) ?? [];
    return [index && values.bookings[index]?.service !== 'Ticket' ? name.replace('bookings', 'services') : name, message];
  }));
  const save = useSave({
    success: invoice ? `${invoice.number} saved` : isQuotation ? 'Quotation saved' : 'Sale invoice saved', refresh: VOUCHER_REFRESH, form: { ...base, fail: (fields) => base.fail(onStep(fields)) },
    onDone: (answer) => navigate(`/sale-invoices/${answer._id}`, { viewTransition: true, replace: Boolean(invoice) }),
  });

  // ---------- Money that the customer pays now ----------
  const taken = invoice?.receipts.filter((one) => one.state !== 'deleted') ?? [];
  const isBank = (account) => account.path.includes(ledger.setup.bank);
  const accountsOf = (mode) => ledger.accounts.filter((item) => !item.isControl && item.active && ledger.moneyControls.some((control) => item.path.includes(control)) && item.branches.includes(values.branch) && (mode === 'Cash') !== isBank(item));
  const isMulti = values.mode === 'Multi';
  const receiptTypes = ledger.voucherTypes.filter((type) => type.kind === 'Receipt' && type.standard !== 'FT' && (isMulti || type.bank === (values.mode !== 'Cash')));
  const receiptType = receiptTypes.some((type) => type._id === values['receipt.type']) ? values['receipt.type'] : (receiptTypes.find((type) => ['CRV', 'BR'].includes(type.standard)) ?? receiptTypes[0])?._id ?? '';
  const takesMoney = !isQuotation && values.mode !== 'Credit' && !taken.length && can('customer-receipts:create');
  const currency = customer?.currency ?? ledger.currency;
  const { precision = 2 } = ledger.currencies.find((item) => item.code === currency) ?? {};
  const usesParts = isMulti && values.parts.some((part) => part.amount);

  function checkGeneral() {
    const problems = missing(values, { type: 'Invoice type', mode: 'Payment mode', date: 'Invoice date', customer: 'Customer', visitType: 'Visit type', printName: 'Print name' });
    if (isForeign && !parseRate(customerRate)) problems.customerRate = `Enter what 1 ${currency} is worth in ${ledger.currency}.`;
    readRates(values, rates, ledger.currency, problems);
    if (!takesMoney) return problems;
    if (isMulti && usesParts && values.parts.some((part) => !part.account || !parseAmount(part.amount))) problems.parts = 'Every part needs an account and an amount.';
    if (!isMulti && values['receipt.amount']) {
      if (!parseAmount(values['receipt.amount'], precision)) problems['receipt.amount'] = 'Enter an amount above zero, like 1,500.50, or leave it empty.';
      if (!values['receipt.account']) problems['receipt.account'] = 'Choose the account that the money goes to.';
    }
    if (!isMulti && values['receipt.account'] && !values['receipt.amount']) problems['receipt.amount'] = 'Enter the amount, or take the account away.';
    return problems;
  }
  const bookingProblems = values.bookings.map((ticket) => {
    const problems = checkBooking(ticket, isQuotation);
    if (!SERVICE_FORMS[ticket.service]?.isForSeveral && !values.passengers.some((pax) => pax._id === ticket.pax)) problems.pax = 'Pax is required.';
    return Object.values(problems).join(' ');
  });
  const checkBookings = (step, wanted) => () => {
    const first = values.bookings.findIndex((one, index) => wanted(one) && bookingProblems[index]);
    if (first < 0) return {};
    const { service, number } = values.bookings[first];
    return { [step]: `${[SERVICE_NAMES[service], number].filter(Boolean).join(' ')}: ${bookingProblems[first]} Open it with the pencil to correct it.` };
  };
  const isTicket = (one) => one.service === 'Ticket';
  const checkPassengers = () => {
    const wrong = options.rules.passport && values.passengers.find((pax) => !pax.passport || !pax.passportExpiry);
    return wrong ? { passengers: `Enter the passport number and expiry date of ${wrong.name}. The rule checkboxes make them required.` } : {};
  };
  const checkReview = (post) => () => {
    const problems = {};
    if ((isPosted || errors.reason) && !values.reason.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    if (!values.bookings.length && (isPosted || post)) problems.bookings = 'Add at least one ticket or other service before you post. You can save a draft without one.';
    return problems;
  };

  async function submit(post) {
    const wrong = checkReview(post)();
    if (Object.keys(wrong).length) { base.fail(wrong); return wrong; }
    const receipt = !takesMoney || !(isMulti ? usesParts : values['receipt.amount']) ? null : {
      type: receiptType, account: isMulti ? '' : values['receipt.account'], amount: isMulti ? 0 : parseAmount(values['receipt.amount'], precision), chequeNumber: isMulti ? '' : values['receipt.chequeNumber'],
      parts: isMulti ? values.parts.map((part) => ({ ...part, amount: parseAmount(part.amount) })) : [],
    };
    const pick = (keys) => Object.fromEntries(keys.map((key) => [key, values[key]]));
    try {
      await save.mutateAsync({
        path: invoice ? `/invoices/${invoice._id}` : '/invoices', method: invoice ? 'PUT' : 'POST',
        body: {
          ...pick(['type', 'mode', 'date', 'adjustmentDate', 'customer', 'visitType', 'printName', 'officer', 'staff', 'clientXo', 'remarks', 'iataNumber', 'reason']), version: invoice?.__v, post,
          customerRate: isForeign ? parseRate(customerRate) : null, ...readRates(values, rates, ledger.currency, {}), passengers: values.passengers.map(passengerBody),
          documents: values.documents.map(({ key: _key, ...one }) => one), bookings: values.bookings.map((ticket) => bookingBody({ ...ticket, supplierRate: sidesOf(ticket).rate.supplier }, sidesOf(ticket).digits)), receipt,
        },
      });
      return null;
    } catch (error) {
      return onStep(error.fields);
    }
  }

  const total = (side) => prices.reduce((sum, { data }) => sum + (data?.totals[side].companyNet ?? 0), 0);
  const lists = { form: base, options, head, sidesOf, prices, isQuotation, company: ledger.currency, bookingProblems, invoice };
  const steps = [
    {
      title: 'General information', description: `Saved in ${branch.name}.`,
      fields: ['type', 'mode', 'date', 'adjustmentDate', 'customer', 'visitType', 'printName', 'officer', 'staff', 'clientXo', 'remarks', 'iataNumber', 'customerRate', 'branchRate', 'groupRate', 'receipt', 'parts'], check: checkGeneral,
      content: (
        <>
          <div className="mb-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            <SelectField form={form} name="type" label="Invoice type" required options={asChoices(options.types)} disabled={Boolean(invoice)} hint={isQuotation ? 'A quotation is not a sale: it never posts.' : invoice ? `Number ${invoice.number}` : 'The number is given when you save.'} />
            <SelectField form={form} name="mode" label="Payment mode" required options={asChoices(options.modes)} />
            <TextField form={form} name="date" label="Invoice date" type="date" required />
            <SearchField form={form} name="customer" label="Customer" required options={optionsOf(options.customers)} />
            <SearchField form={form} name="visitType" label="Visit type" required options={optionsOf(options.visitTypes)} disabled={Boolean(invoice)} hint={invoice ? 'It decided the prefix of the number, so it cannot change.' : undefined} />
            <TextField form={form} name="adjustmentDate" label="Adjustment date" type="date" hint="The date in the ledger. Leave empty to use the invoice date." />
            <TextField form={form} name="printName" label="Print name" required maxLength={100} />
            <SearchField form={form} name="officer" label="SPO" options={optionsOf(options.officers)} emptyLabel="None" />
            <SearchField form={form} name="staff" label="Staff" options={optionsOf(options.staff)} emptyLabel="None" />
            <TextField form={form} name="clientXo" label="Client XO" maxLength={50} />
            <SearchField form={form} name="iataNumber" label="IATA number" options={optionsOf(options.iataNumbers)} emptyLabel="None" />
            {isForeign && <TextField form={{ ...form, values: { customerRate } }} name="customerRate" label="Customer exchange rate" required inputMode="decimal" hint={`${ledger.currency} for 1 ${currency}. New tickets start with it.`} />}
            <TextField form={form} name="remarks" label="Remarks" multiline maxLength={500} className="sm:col-span-2 xl:col-span-3" />
          </div>
          {takesMoney && (
            <fieldset className="mb-8">
              <legend className="mb-1 text-lg font-semibold text-navy">Money received now</legend>
              <p className="mb-4 text-sm text-muted-foreground">It is saved as a customer receipt of its own, linked to this invoice. Leave the amount empty when nothing is paid yet.</p>
              {isMulti ? <Parts form={form} accountsOf={accountsOf} /> : (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                  <AccountField form={form} name="receipt.account" label={values.mode === 'Cash' ? 'Cash account' : 'Bank account'} accounts={accountsOf(values.mode)} emptyLabel="None" />
                  <TextField form={form} name="receipt.amount" label={`Receipt amount in ${currency}`} inputMode="decimal" />
                  <SelectField form={{ ...form, values: { 'receipt.type': receiptType } }} name="receipt.type" label="Receipt no." options={receiptTypes.map((type) => ({ value: type._id, label: `${type.prefix}, ${type.title}` }))} hint="The number is given when you save." />
                  {values.mode !== 'Cash' && <TextField form={form} name="receipt.chequeNumber" label="Cheque number" maxLength={50} />}
                </div>
              )}
            </fieldset>
          )}
          {taken.length > 0 && <p className="mb-8">Money received with this invoice: {taken.map((one, index) => <span key={one._id}>{index > 0 && ', '}<Link to={`/receipts/${one._id}`} className="text-primary underline-offset-4 hover:underline">{one.number}</Link></span>)}.</p>}
          <ExchangeRates form={form} rates={rates} branch={branch} company={ledger.currency} what="invoice" />
        </>
      ),
    },
    { title: 'Passengers', description: 'Everybody who travels on this invoice.', fields: ['passengers'], check: checkPassengers, content: <Passengers form={base} options={options} bookings={values.bookings} /> },
    { title: 'Tickets', description: 'Each ticket with its routes and charges.', fields: ['bookings'], check: checkBookings('bookings', isTicket), content: <Bookings key="tickets" step="bookings" services={['Ticket']} {...lists} /> },
    { title: 'Other services', description: 'Hotels, transport, visas, insurance and anything else.', fields: ['services'], check: checkBookings('services', (one) => !isTicket(one)), content: <Bookings key="services" step="services" services={Object.keys(SERVICE_FORMS)} {...lists} /> },
    { title: 'Documents', description: 'Papers that the customer handed in.', fields: ['documents'], content: <Documents form={base} options={options} /> },
    {
      title: 'Review', description: 'Check the figures before you save.', fields: ['reason'], check: checkReview(false),
      content: (
        <div className="flex flex-col gap-8">
          <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
            {Object.entries({ Customer: customer?.name, 'Print name': values.printName, 'Invoice date': formatDate(values.date), 'Counts in the ledger from': formatDate(values.adjustmentDate || values.date), 'Payment mode': values.mode, Passengers: values.passengers.length, Tickets: values.bookings.filter(isTicket).length, 'Other services': values.bookings.filter((one) => !isTicket(one)).length, SPO: options.officers.find((one) => one._id === values.officer)?.name }).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value || (value === 0 ? 0 : 'None')}</dd></div>)}
          </dl>
          <DataTable
            caption="Bookings of this invoice"
            rows={values.bookings.map((ticket, index) => ({ ...ticket, price: prices[index] }))}
            rowKey={(ticket) => ticket.key}
            empty="No ticket or other service is added yet."
            columns={[
              { label: 'Service', value: (ticket) => SERVICE_NAMES[ticket.service] },
              { label: 'Number', value: (ticket) => ticket.number || (ticket.auto ? 'Automatic' : 'Not entered') },
              { label: 'Pax name', value: (ticket) => paxNames(ticket, values.passengers) },
              ...[['Customer', 'customer'], ['Supplier', 'supplier']].map(([label, side]) => ({ label: `${label} total`, className: 'text-right', value: ({ price }) => (price.error ? <span className="text-destructive">{price.error.message}</span> : price.data ? money(price.data.totals[side].companyNet) : '…') })),
              { label: 'Margin', className: 'text-right', value: ({ price }) => (price.data && !price.error ? money(price.data.totals.margin) : '') },
            ]}
          />
          <dl className="ml-auto grid w-full max-w-sm grid-cols-2 gap-y-2">
            <dt>Receivable</dt><dd className="text-right font-semibold text-navy">{money(total('customer'))}</dd>
            <dt>Payable</dt><dd className="text-right font-semibold text-navy">{money(total('supplier'))}</dd>
            <dt className="border-t pt-2">Difference</dt><dd className="border-t pt-2 text-right font-semibold text-navy">{money(total('customer') - total('supplier'))}</dd>
          </dl>
          {errors.bookings && <p role="alert" className="text-sm text-destructive">{errors.bookings}</p>}
          {isPosted && <p>This invoice is posted. Saving cancels the old ledger entry of each changed booking and posts the corrected one.</p>}
          {(invoice || errors.reason) && <ReasonField form={form} required={isPosted} />}
        </div>
      ),
    },
  ];
  return (
    <StepForm
      steps={steps} form={base} isEdit={Boolean(invoice)} cancelTo={invoice ? `/sale-invoices/${invoice._id}` : '/sale-invoices'} pending={save.isPending}
      saveLabel={isPosted ? 'Save correction' : canPost && !invoice ? 'Save and post' : isQuotation ? 'Save quotation' : canPost ? 'Save changes' : 'Save draft'}
      onSave={() => submit(canPost && !invoice)}
      second={isPosted || !canPost ? undefined : invoice ? { label: 'Save and post', onSave: () => submit(true) } : { label: 'Save draft', onSave: () => submit(false) }}
    />
  );
}

const Wrong = ({ message }) => message && <p role="alert" className="mt-3 text-sm text-destructive">{message}</p>;
const IconButton = ({ label, icon: Icon, onClick, className = 'text-primary', disabled }) => <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={disabled} onClick={onClick}><Icon className={className} /></Button>;

function Passengers({ form, options, bookings }) {
  const { passengers } = form.values;
  const [editing, setEditing] = useState(null); // { pax } or { pax: null }
  const type = options.defaults.paxType || 'Adult';
  const needed = Boolean(options.rules.passport);
  const fields = [
    { name: 'name', label: 'Pax', required: true, maxLength: 100, hint: 'As in the passport.' }, { name: 'type', label: 'Pax type', type: 'select', required: true, first: type, options: asChoices(options.paxTypes) },
    { name: 'passport', label: 'PP no.', required: needed, maxLength: 30 }, { name: 'cnic', label: 'CNIC', maxLength: 30 }, { name: 'email', label: 'Email', maxLength: 100, check: (value) => !/^\S+@\S+\.\S+$/.test(value.trim()) && 'Enter a full email address, like name@example.com.' }, { name: 'phone', label: 'Phone', maxLength: 50 },
    { name: 'passportExpiry', label: 'Passport expiry date', type: 'date', required: needed }, { name: 'ntn', label: 'NTN', maxLength: 50 }, { name: 'nationality', label: 'Nationality', type: 'search', first: options.defaults.country ?? '', options: optionsOf(options.countries), emptyLabel: 'None' }, { name: 'poi', label: 'POI', maxLength: 100 },
  ];
  const isUsed = (pax) => bookings.some((booking) => paxOf(booking, [pax]).length);
  function save(body) {
    form.set('passengers', editing.pax ? passengers.map((pax) => (pax._id === editing.pax._id ? { ...pax, ...body } : pax)) : [...passengers, { _id: newId(), ...body }]);
    setEditing(null);
  }
  const empty = { passport: '', passportExpiry: '', cnic: '', email: '', phone: '', ntn: '', nationality: '', poi: '' };
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button type="button" onClick={() => setEditing({ pax: null })}><Plus /> Add passenger</Button>
        <Button type="button" variant="outline" onClick={() => form.set('passengers', [...passengers, { ...empty, _id: newId(), name: `Passenger ${passengers.length + 1}`, type }])}><UserRound /> Dummy pax</Button>
      </div>
      <DataTable
        caption="Passengers" rows={passengers} empty="Add the first passenger. A dummy pax keeps a place until the name is known."
        columns={[
          { label: 'Name', value: (pax) => pax.name }, { label: 'Type', value: (pax) => pax.type }, { label: 'Passport no.', value: (pax) => pax.passport }, { label: 'Passport expiry date', value: (pax) => formatDate(pax.passportExpiry) },
          {
            label: 'Actions', className: 'py-1', value: (pax) => (
              <div className="-ml-2 flex">
                <IconButton label={`Edit ${pax.name}`} icon={Pencil} onClick={() => setEditing({ pax })} />
                <IconButton label={isUsed(pax) ? `${pax.name} is on a booking` : `Delete ${pax.name}`} icon={Trash2} className="text-destructive" disabled={isUsed(pax)} onClick={() => form.set('passengers', passengers.filter((one) => one._id !== pax._id))} />
              </div>
            ),
          },
        ]}
      />
      <Wrong message={Object.entries(form.errors).find(([name]) => name.startsWith('passengers'))?.[1]} />
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">{editing && <RecordForm title="passenger" fields={fields} record={editing.pax} onSave={save} onClose={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </>
  );
}

const dateOf = (key) => (booking) => formatDate(booking[key]);
// The columns of each list, as in WizPK. The totals, the status and the buttons follow them.
const COLUMNS = {
  Ticket: () => [], Hotel: () => [['Check-in', dateOf('checkIn')], ['Check-out', dateOf('checkOut')]], Transport: () => [['Booking name', (one) => one.bookingName]],
  Visa: (nameOf) => [['Supplier', nameOf('suppliers', 'supplier')], ['Vendor', nameOf('vendors', 'vendor')]], Insurance: (nameOf) => [['Supplier', nameOf('suppliers', 'supplier')], ['Vendor', nameOf('vendors', 'vendor')]], General: () => [],
};
// The lists of some services, with one form for all of them. `step` is the name of the message below the lists.
function Bookings({ step, services, form, options, head, sidesOf, prices, isQuotation, company, bookingProblems, invoice }) {
  const money = useMoney();
  const { bookings, passengers } = form.values;
  const [editing, setEditing] = useState(null);
  const start = (ticket) => setEditing({ ...ticket, isNew: true });
  function change(list) {
    form.set(step); // takes the message of this step away
    form.set('bookings', list);
  }
  function save({ isNew, ...ticket }) {
    change(isNew ? [...bookings, ticket] : bookings.map((one) => (one.key === ticket.key ? ticket : one)));
    setEditing(null);
  }
  function duplicate(ticket) {
    const own = ticket.service === 'Ticket' ? { number: ticket.number && nextTicket(ticket.number, 1 + ticket.conjunctions.length), conjunctions: [] } : { number: ticket.number && String(Date.now()) };
    start({ ...ticket, key: newId(), _id: '', saved: undefined, refresh: false, ...own });
  }
  if (!passengers.length) return <p className="border-y py-8 text-muted-foreground">Add the passengers first. Every booking is for one or more of them.</p>;
  const without = (service) => (passengers.find((pax) => !bookings.some((one) => one.service === service && one.pax === pax._id)) ?? passengers[0])._id;
  const add = (service) => start(service === 'Ticket' ? newTicket(options, without(service)) : newService(service, options, { pax: without(service), printName: form.values.printName }));
  const nameOf = (list, key) => (booking) => (options.services[booking.service][list] ?? options[list]).find((one) => one._id === booking[key])?.name;
  const isTickets = step === 'bookings';
  const shown = services.map((service) => [service, bookings.map((ticket, index) => ({ ...ticket, index, price: prices[index] })).filter((one) => one.service === service)]).filter(([, rows]) => isTickets || rows.length);
  const totalOf = (side) => ({ price, index }) => (bookingProblems[index] ? '' : price?.error ? <span className="text-destructive">{price.error.message}</span> : price?.data ? money(price.data.totals[side].companyNet) : '…');
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">{services.map((service) => <Button key={service} type="button" variant={isTickets ? 'default' : 'outline'} onClick={() => add(service)}><Plus /> Add {SERVICE_FORMS[service]?.name ?? 'ticket'}</Button>)}</div>
      {!shown.length && <p className="border-y py-8 text-muted-foreground">There is no hotel, transport, visa, insurance or other service on this invoice yet.</p>}
      {shown.map(([service, rows]) => (
        <section key={service} className="mb-8 last:mb-0">
          {!isTickets && <h3 className="mb-1 font-semibold text-navy">{SERVICE_FORMS[service].title}</h3>}
          <DataTable
            caption={SERVICE_FORMS[service]?.title ?? 'Tickets'} rows={rows} rowKey={(ticket) => ticket.key} empty="There is no ticket on this invoice yet."
            columns={[
              { label: isTickets ? 'Ticket number' : 'Booking number', className: 'whitespace-nowrap', value: (ticket) => <>{ticket.number || (ticket.auto ? 'Automatic' : '')}{bookingProblems[ticket.index] && <span className="block whitespace-normal text-destructive">{bookingProblems[ticket.index]}</span>}</> },
              SERVICE_FORMS[service]?.isForSeveral ? { label: 'Pax', className: 'text-right', value: (ticket) => ticket.paxes.length } : { label: 'Pax name', className: 'min-w-28', value: (ticket) => paxNames(ticket, passengers) },
              ...COLUMNS[service](nameOf).map(([label, value]) => ({ label, value })),
              ...(isTickets ? [{ label: 'Issue status', value: (ticket) => ticket.status }, { label: 'Issue date', value: dateOf('issueDate') }] : []),
              { label: 'Customer total', className: 'text-right', value: totalOf('customer') }, { label: 'Supplier total', className: 'text-right', value: totalOf('supplier') }, { label: 'Status', value: () => 'Invoice' },
              {
                label: 'Actions', className: 'sticky right-0 bg-background py-1', value: (ticket) => {
                  const name = ticket.number || `${SERVICE_FORMS[service]?.name ?? 'ticket'} ${ticket.index + 1}`;
                  return (
                    <div className="-ml-2 flex">
                      <IconButton label={`Edit ${name}`} icon={Pencil} onClick={() => setEditing(bookings[ticket.index])} />
                      <IconButton label={`Duplicate ${name}`} icon={Copy} onClick={() => duplicate(bookings[ticket.index])} />
                      <IconButton label={`Delete ${name}`} icon={Trash2} className="text-destructive" onClick={() => change(bookings.filter((one) => one.key !== ticket.key))} />
                    </div>
                  );
                },
              },
            ]}
          />
        </section>
      ))}
      {invoice && invoice.bookings.length > bookings.length && <p className="mt-3 text-sm text-muted-foreground">Bookings that you take off are removed when you save. The history keeps them.</p>}
      <Wrong message={Object.entries(form.errors).find(([name]) => name.startsWith(step))?.[1]} />
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-[min(80rem,calc(100%-2rem))]" onInteractOutside={(event) => event.preventDefault()}>
          {editing && <BookingEditor key={editing.key} {...{ ticket: editing, head, options, passengers, sidesOf, isQuotation, company, onSave: save }} others={prices.filter((_, index) => bookings[index]?.key !== editing.key).map((one) => one.data)} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Documents({ form, options }) {
  const { documents } = form.values;
  const [editing, setEditing] = useState(null);
  const fields = [
    { name: 'document', label: 'Document', type: 'search', required: true, options: optionsOf(options.documents) }, { name: 'reference', label: 'Reference', maxLength: 100 },
    { name: 'status', label: 'Status', maxLength: 50, hint: 'For example Received or Returned.' }, { name: 'count', label: 'NOD', type: 'whole', required: true, first: '1', hint: 'Number of documents.', check: (value) => Number(value) > 999 && 'Enter at most 999.' },
  ];
  const nameOf = (one) => options.documents.find((item) => item._id === one.document)?.name ?? 'Document';
  function save(body) {
    form.set('documents', editing.row ? documents.map((one) => (one.key === editing.row.key ? { ...one, ...body } : one)) : [...documents, { key: newId(), ...body }]);
    setEditing(null);
  }
  return (
    <>
      <Button type="button" className="mb-4" onClick={() => setEditing({ row: null })}><Plus /> Add document</Button>
      <DataTable
        caption="Documents" rows={documents} rowKey={(one) => one.key} empty="There is no document on this invoice."
        columns={[
          { label: 'Document', value: nameOf }, { label: 'Reference', value: (one) => one.reference }, { label: 'Status', value: (one) => one.status }, { label: 'NOD', value: (one) => one.count },
          { label: 'Actions', className: 'py-1', value: (one) => <div className="-ml-2 flex"><IconButton label={`Edit ${nameOf(one)}`} icon={Pencil} onClick={() => setEditing({ row: one })} /><IconButton label={`Delete ${nameOf(one)}`} icon={Trash2} className="text-destructive" onClick={() => form.set('documents', documents.filter((other) => other.key !== one.key))} /></div> },
        ]}
      />
      <Wrong message={Object.entries(form.errors).find(([name]) => name.startsWith('documents'))?.[1]} />
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>{editing && <RecordForm title="document" fields={fields} record={editing.row} onSave={save} onClose={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </>
  );
}

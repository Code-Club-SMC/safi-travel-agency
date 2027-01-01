import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { SearchField } from '@/components/AccountField';
import { ExchangeRates, readRates, useRates } from '@/components/ExchangeRates';
import { ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { StepForm } from '@/components/StepForm';
import { useDebounced } from '@/hooks/useDebounced';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { isReady, usePrices, useSides } from '@/hooks/usePrices';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { today } from '@/lib/format';
import { asChoices, bookingBody, bookingOf, newTicket, optionsOf, priceBody } from '@/lib/invoices';
import { rateText } from '@/lib/money';
import { REFUND_TYPES } from '@/lib/refunds';
import { BookingCharges, BookingRates, BookingTaxes, TicketDetails, TicketRoutes } from '@/pages/invoices/BookingEditor';

// The refund of a ticket that was sold before go-live. There is no sale in the books, so the whole ticket is typed.
export function OpeningRefundForm() {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['invoices', 'refund', id], queryFn: () => api(`/opening-refunds/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const options = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  const title = id ? `Edit ${saved.data?.number ?? 'refund'}` : 'Add opening refund';
  const failed = [saved, ledger, options].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !ledger.data || !options.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} {...{ refund: saved.data, ledger: ledger.data, options: options.data }} /></Page>;
}

function firstValues(refund, options, ledger) {
  const head = { type: refund?.type ?? 'Issue', date: refund?.date ?? today(), adjustmentDate: refund && refund.adjustmentDate !== refund.date ? refund.adjustmentDate : '', customer: refund?.customer._id ?? '', oldInvoice: refund?.oldInvoice ?? '', branchRate: rateText(refund?.branchRate), groupRate: rateText(refund?.groupRate), reason: '' };
  if (!refund) return { ...newTicket(options), pax: '', paxType: options.defaults.paxType || 'Adult', ...head };
  const [row] = refund.rows;
  const precisionOf = (code) => ledger.currencies.find((one) => one.code === code)?.precision ?? 2;
  const digits = { customer: precisionOf(refund.currency), supplier: precisionOf(options.suppliers.find((one) => one._id === refund.input.supplier)?.currency) };
  return { ...bookingOf({ ...row, ...row.ticket, _id: row._id, input: refund.input, dynamicFields: [], pax: row.people[0].name, noCost: false }, digits), paxType: row.people[0].type, ...head };
}

function Form({ refund, ledger, options }) {
  const navigate = useNavigate();
  const can = useCan();
  const money = useMoney();
  const { data: me } = useMe();
  const base = useForm(() => firstValues(refund, options, ledger));
  const { values, errors } = base;
  const branch = refund?.branch ?? me.branches.find((one) => one._id === me.branch);
  const rates = useRates(values.date);
  const head = { customer: values.customer, officer: '', customerRate: '', date: values.date, passengers: [] };
  const sidesOf = useSides(head, options, ledger.currency);
  // The PNR group of an old ticket is information only, so it decides no supplier and no cost.
  const plain = { ...base, values: { ...values, block: '' } };
  const { currency, digits, rate } = sidesOf(plain.values);
  const held = useDebounced(plain.values);
  const [{ data: price, error: priceError }] = usePrices([held], head, sidesOf, '/opening-refunds/price');
  const ready = isReady(plain.values, head) ? price : null;
  const { fields, refundFields } = options.services.Ticket;
  const isPosted = refund?.state === 'posted';
  const canPost = can('refund-posting:update');
  const save = useSave({
    success: refund ? `${refund.number} saved` : 'Refund saved', refresh: VOUCHER_REFRESH, form: { ...base, fail: (wrong) => base.fail(Object.fromEntries(Object.entries(wrong).map(([name, message]) => [name.replace(/^ticket\./, ''), message]))) },
    onDone: (answer) => navigate(`/opening-refunds/${answer._id}`, { viewTransition: true, replace: true }),
  });
  const ticket = { ...values, customerRate: rate.customer, supplierRate: rate.supplier };
  const submit = (post) => save.mutate({
    path: refund ? `/opening-refunds/${refund._id}` : '/opening-refunds', method: refund ? 'PUT' : 'POST',
    body: { version: refund?.__v, reason: values.reason, post, type: values.type, date: values.date, adjustmentDate: values.adjustmentDate, remarks: values.remarks, customer: values.customer, oldInvoice: values.oldInvoice, ...readRates(values, rates, ledger.currency, {}), ticket: bookingBody(ticket, digits) },
  });
  function check() {
    const problems = missing(values, { type: 'Refund type', date: 'Date', customer: 'Customer', ticketType: 'Ticket type', pax: 'Pax', supplier: 'Supplier', number: 'Ticket number', documentType: 'Document type', sector: 'Sector', gds: 'GDS', vendor: 'Airline', category: 'Category' });
    if (values.conjunctions.some((one) => !one.number.trim())) problems.conjunctions = 'Every conjunction ticket needs its number. Enter it, or remove the ticket.';
    return problems;
  }
  function checkAmounts() {
    const problems = {};
    priceBody(ticket, digits, problems);
    for (const side of ['customer', 'supplier']) if (currency[side] !== ledger.currency && !rate[side]) problems[`${side}Rate`] = `Enter what 1 ${currency[side]} is worth in ${ledger.currency}.`;
    readRates(values, rates, ledger.currency, problems);
    if ((isPosted || errors.reason) && !values.reason.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    return problems;
  }
  const hasOtherRates = rates && [rates.branch.currency, rates.group.currency].some((one) => one !== ledger.currency);
  const messages = [priceError && isReady(plain.values, head) && priceError.message, errors.amounts].filter(Boolean);
  const steps = [
    {
      title: 'Refund and ticket', description: `For a ticket that was sold before the books started. Saved in ${branch.name}.`, check,
      content: (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextField form={base} name="date" label="Date" type="date" required />
            <TextField form={base} name="adjustmentDate" label="Adjustment date" type="date" hint="Leave empty to use the date." />
            <SelectField form={base} name="type" label="Refund type" required options={asChoices(REFUND_TYPES)} />
            <SearchField form={base} name="customer" label="Customer" required options={optionsOf(options.customers)} disabled={isPosted} hint={isPosted ? 'Unpost the refund to change it.' : undefined} />
            <TextField form={base} name="oldInvoice" label="Invoice no." maxLength={50} hint="The refund settles the opening invoice with this number." />
          </div>
          <TicketDetails form={base} base={base} options={options} opening />
        </div>
      ),
    },
    { title: 'Routes', description: 'Where the ticket was for.', content: <div className="flex flex-col gap-6"><TicketRoutes base={base} options={options} /></div> },
    {
      title: 'Charges and summary', description: 'What is given back. CC is what is kept, on either side.', check: checkAmounts,
      content: (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><BookingRates base={base} currency={currency} rate={rate} company={ledger.currency} /></div>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <BookingCharges base={plain} fields={[...fields, ...refundFields]} price={ready} currency={currency} digits={digits} />
            <div className="flex min-w-0 flex-col gap-6">
              <BookingTaxes base={plain} options={options} price={ready} currency={currency} company={ledger.currency} />
              <section>
                <h3 className="mb-2 font-semibold text-navy">Summary</h3>
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  <dt>Customer net</dt><dd className="text-right font-semibold">{money(ready?.totals.customer.companyNet ?? 0)}</dd>
                  <dt>Supplier net</dt><dd className="text-right font-semibold">{money(ready?.totals.supplier.companyNet ?? 0)}</dd>
                </dl>
                {messages.map((message) => <p key={message} role="alert" className="mt-2 text-sm text-destructive">{message}</p>)}
              </section>
            </div>
          </div>
          {hasOtherRates && <ExchangeRates form={base} rates={rates} branch={branch} company={ledger.currency} what="refund" />}
          {isPosted && <p>This refund is posted. Saving cancels its old ledger entry and posts the corrected one.</p>}
          {(refund || errors.reason) && <ReasonField form={base} required={isPosted} />}
        </div>
      ),
    },
  ];
  return (
    <StepForm
      steps={steps} form={base} cancelTo={refund ? `/opening-refunds/${refund._id}` : '/opening-refunds'} pending={save.isPending}
      saveLabel={isPosted ? 'Save correction' : canPost ? 'Save and post' : 'Save draft'} onSave={() => submit(canPost && !isPosted)}
      second={isPosted || !canPost ? undefined : { label: 'Save draft', onSave: () => submit(false) }}
    />
  );
}

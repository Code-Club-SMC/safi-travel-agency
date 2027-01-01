import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useState } from 'react';
import { SearchField } from '@/components/AccountField';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger } from '@/hooks/useLedger';
import { asOptions } from '@/hooks/useLists';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { paperOf } from '@/lib/invoicePapers';
import { PRINTS } from '@/lib/invoices';
import { paxOf } from '@/lib/serviceForms';
import { Printed } from '@/pages/invoices/InvoicePrint';
import { usePartyOptions } from '@/reports/parties';

const TITLE = 'Customized invoice';
const START = { customer: '', from: '', to: '', invoice: '', billTo: '', address: '', phone: '', fax: '', number: '', date: '', layout: 'report' };
const LAYOUTS = Object.entries(PRINTS).map(([value, label]) => ({ value, label }));
const clientOf = ({ customer, printName }) => ({ billTo: printName || customer.name, address: [customer.address1, customer.address2].filter(Boolean).join(', '), phone: customer.phone1 ?? '', fax: customer.fax ?? '' });

// Prints a saved invoice for some of its passengers, or in another name. Nothing is saved.
export function CustomizedInvoice() {
  const parties = usePartyOptions();
  const ledger = useLedger();
  const form = useForm(START);
  const { customer, from, to, layout } = form.values;
  const [invoice, setInvoice] = useState(null); // the chosen one, with its bookings
  const [chosen, setChosen] = useState([]); // passenger ids
  const [marked, setMarked] = useState([]);
  const [isPaper, setIsPaper] = useState(false);
  const inOrder = !from || !to || from <= to;
  const list = useQuery({ queryKey: ['report', 'customized-invoice', customer, from, to], queryFn: () => api(`/reports/customized-invoice?${new URLSearchParams({ customer, from, to })}`), enabled: Boolean(customer) && inOrder });
  const [problem, setProblem] = useState(null);
  const failed = [parties, ledger, list].find((query) => query.error);
  if (failed) return <Page title={TITLE}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if (!parties.data || !ledger.data) return <Page title={TITLE}><Loading /></Page>;

  function clear(values = START) {
    form.setValues(values);
    form.fail({});
    setInvoice(null);
    setChosen([]);
    setMarked([]);
    setProblem(null);
  }
  // Another customer or period has other invoices, so what was chosen below no longer counts.
  const narrow = { ...form, set: (name, value) => clear({ ...START, customer, from, to, layout, [name]: value }) };
  async function choose(id) {
    clear({ ...START, customer, from, to, layout, invoice: id });
    if (!id) return;
    try {
      const [found] = await api('/reports/customized-invoice/documents', { method: 'POST', body: { ids: [id] } });
      if (!found) return form.fail({ invoice: 'This invoice is no longer posted. Choose another one.' });
      setInvoice(found);
      form.setValues({ ...START, customer, from, to, layout, invoice: id, ...clientOf(found), number: found.number, date: found.date });
    } catch (error) {
      setProblem({ error, retry: () => choose(id) });
    }
  }
  function show(event) {
    event.preventDefault();
    const problems = missing(form.values, { customer: 'Customer', invoice: 'Sale invoice', billTo: 'Bill to', number: 'Invoice number', date: 'Invoice date' });
    if (invoice && !chosen.length) problems.passengers = 'Move at least one passenger to the selected list.';
    form.fail(problems);
    if (invoice && !Object.keys(problems).length) setIsPaper(true);
  }
  const { billTo, address, phone, fax, number, date } = form.values;
  if (isPaper) {
    const { precision = 2 } = ledger.data.currencies.find((currency) => currency.code === invoice.currency) ?? {};
    const shown = { ...invoice, number, date };
    const paper = paperOf(layout, shown, { precision, currency: invoice.currency, passengers: chosen, billTo: { name: billTo, address, phone, fax } });
    return <Printed title={`${TITLE}, ${number}`} invoice={shown} paper={paper} back={{ onClick: () => setIsPaper(false), label: 'Back to the choices' }} />;
  }

  const flown = invoice?.passengers.filter((pax) => invoice.bookings.some((booking) => paxOf(booking, [pax]).length)) ?? [];
  const move = (ids, on) => {
    setChosen(on ? [...chosen, ...ids] : chosen.filter((id) => !ids.includes(id)));
    setMarked([]);
  };
  const lists = [['All passengers', flown.filter((pax) => !chosen.includes(pax._id))], ['Selected passengers', flown.filter((pax) => chosen.includes(pax._id))]];
  const markedIn = (list) => list.map((pax) => pax._id).filter((id) => marked.includes(id));
  const idsOf = (index) => lists[index][1].map((pax) => pax._id);
  const mover = (label, Icon, ids, on) => <Button key={label} type="button" variant="outline" size="icon-sm" aria-label={label} title={label} disabled={!ids.length} onClick={() => move(ids, on)}><Icon /></Button>;
  const passengers = ([title, list]) => (
    <fieldset key={title} className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      <div className="h-44 overflow-y-auto rounded-md border px-3 py-1">
        {list.map((pax) => <CheckField key={pax._id} label={pax.name} checked={marked.includes(pax._id)} onChange={(on) => setMarked((ids) => (on ? [...ids, pax._id] : ids.filter((id) => id !== pax._id)))} />)}
        {!list.length && <p className="py-2 text-sm text-muted-foreground">{invoice ? 'Nobody is in this list.' : 'Choose a sale invoice first.'}</p>}
      </div>
    </fieldset>
  );
  const named = lists[1][1].length ? lists[1][1] : flown;
  return (
    <Page title={TITLE}>
      <p className="mb-6 max-w-prose text-sm text-muted-foreground">Prints an invoice for some of its passengers, or in another name. It does not change the saved invoice or any balance.</p>
      <form noValidate onSubmit={show}>
        <h2 className="mb-4 text-lg font-semibold text-navy">Invoice details</h2>
        <div className="mb-5 grid gap-5 sm:grid-cols-2">
          <SearchField form={narrow} name="customer" label="Customer" required options={asOptions(parties.data.customers)} />
          <SearchField form={{ ...form, set: (_name, id) => choose(id) }} name="invoice" label="Sale invoice" required disabled={!customer || !list.data} hint={list.data && !list.data.length ? 'This customer has no posted invoice in these dates.' : undefined} options={(list.data ?? []).map((one) => ({ _id: one._id, code: one.number, title: formatDate(one.date) }))} />
          <TextField form={narrow} name="from" label="From date" type="date" />
          <TextField form={{ ...narrow, errors: { ...form.errors, ...(!inOrder && { to: 'The To date must be the same as or after the From date.' }) } }} name="to" label="To date" type="date" />
        </div>
        {problem && <LoadError {...problem} />}
        <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
          {passengers(lists[0])}
          <div className="flex justify-center gap-2 sm:flex-col">
            {mover('Select the ticked passengers', ChevronRight, markedIn(lists[0][1]), true)}
            {mover('Select all passengers', ChevronsRight, idsOf(0), true)}
            {mover('Take out the ticked passengers', ChevronLeft, markedIn(lists[1][1]), false)}
            {mover('Take out all passengers', ChevronsLeft, idsOf(1), false)}
          </div>
          {passengers(lists[1])}
        </div>
        {form.errors.passengers && <p role="alert" className="mt-2 text-sm text-destructive">{form.errors.passengers}</p>}

        <h2 className="mt-8 mb-4 border-t pt-6 text-lg font-semibold text-navy">Reporting details</h2>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={!invoice} onClick={() => form.setValues({ ...form.values, ...clientOf(invoice) })}>Bill to client</Button>
          <Button type="button" variant="outline" size="sm" disabled={!invoice} onClick={() => form.setValues({ ...form.values, billTo: named[0]?.name ?? '', address: '', phone: named[0]?.phone ?? '', fax: '' })}>Bill to passenger name</Button>
        </div>
        <datalist id="bill-to">{invoice && [invoice.customer.name, ...flown.map((pax) => pax.name)].map((name) => <option key={name} value={name} />)}</datalist>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField form={form} name="billTo" label="Bill to" required list="bill-to" maxLength={150} hint="Choose a name or type one" />
          <TextField form={form} name="address" label="Address" maxLength={300} />
          <TextField form={form} name="phone" label="Phone" maxLength={50} />
          <TextField form={form} name="fax" label="Fax" maxLength={50} />
          <TextField form={form} name="number" label="Invoice number" required maxLength={50} />
          <TextField form={form} name="date" label="Invoice date" type="date" required />
          <SelectField form={form} name="layout" label="Invoice format" required options={LAYOUTS} />
        </div>
        <div className="mt-8 flex justify-between gap-3 border-t pt-5">
          <Button type="button" variant="outline" onClick={() => clear()}>Clear</Button>
          <Button type="submit">Show the invoice</Button>
        </div>
      </form>
    </Page>
  );
}

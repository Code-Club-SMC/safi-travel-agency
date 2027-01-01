import { useMutation } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { asChoices } from '@/lib/invoices';
import { REFUND_TYPES } from '@/lib/refunds';
import { SERVICE_NAMES } from '@/lib/serviceForms';

const SERVICES = ['Ticket', 'Visa', 'Hotel', 'Transport', 'Insurance', 'General'];
// The first questions of a refund: which invoice it is for, and what is given back whole. The next page has the amounts.
export function StartRefund() {
  const navigate = useNavigate();
  const can = useCan();
  const form = useForm({ type: 'Issue', date: today(), adjustmentDate: '', against: 'sale', invoice: '', ticket: '', pnr: '' });
  const [full, setFull] = useState([]);
  const [found, setFound] = useState([]);
  const { values } = form;
  const open = ({ _id }) => navigate(`/refund-invoices/add?${new URLSearchParams({ invoice: _id, type: values.type, date: values.date, ...(values.adjustmentDate && { adjustmentDate: values.adjustmentDate }), ...(full.length && { full: full.join() }) })}`, { viewTransition: true });
  const find = useMutation({
    mutationFn: (query) => api(`/refunds/find?${new URLSearchParams(query)}`),
    onSuccess: ({ invoices }, query) => { if (query.invoice) open(invoices[0]); else if (invoices.length === 1) { setFound([]); form.set('invoice', invoices[0].number); } else setFound(invoices); },
    onError: (error) => { if (error.fields) form.fail(error.fields); else if (error.status !== 401) toast.error(error.message); },
  });
  function submit(event) {
    event.preventDefault();
    if (values.against === 'opening') return navigate('/opening-refunds/add', { viewTransition: true });
    const problems = missing(values, { date: 'Refund date', invoice: 'Sale invoice number' });
    if (Object.keys(problems).length) return form.fail(problems);
    return find.mutate({ invoice: values.invoice.trim() });
  }
  const search = (name, label) => (values[name].trim() ? find.mutate({ [name]: values[name].trim() }) : form.fail({ [name]: `Enter the ${label} first.` }));
  const finder = (name, label) => (
    <div className="flex items-start gap-2">
      <TextField form={form} name={name} label={label} maxLength={30} className="flex-1" onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); search(name, label); } }} />
      <Button type="button" variant="outline" size="icon" className="mt-6" aria-label={`Find the invoice by ${label}`} disabled={find.isPending} onClick={() => search(name, label)}><Search /></Button>
    </div>
  );
  const isSale = values.against === 'sale';
  return (
    <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <TextField form={{ values: {}, errors: {}, set() {} }} name="number" label="Refund number" required disabled placeholder="Given when you save" />
        <SelectField form={form} name="type" label="Refund type" required options={asChoices(REFUND_TYPES)} />
        <TextField form={form} name="date" label="Refund date" type="date" required />
        <TextField form={form} name="adjustmentDate" label="Refund adjustment date" type="date" hint="Leave empty to use the refund date." />
        <SelectField form={form} name="against" label="Refund against" required options={[{ value: 'sale', label: 'Sale invoice' }, ...(can('opening-refunds:create') ? [{ value: 'opening', label: 'Ticket from before go-live' }] : [])]} />
        {isSale && <TextField form={form} name="invoice" label="Sale invoice number" required maxLength={50} />}
        {isSale && finder('ticket', 'Ticket no.')}
        {isSale && finder('pnr', 'PNR')}
      </div>
      {isSale && found.length > 0 && (
        <div className="appear" role="status">
          <p className="mb-2 text-sm">Several invoices match. Choose one.</p>
          <div className="flex flex-wrap gap-2">{found.map((one) => <Button key={one._id} type="button" size="sm" variant="outline" onClick={() => { form.set('invoice', one.number); setFound([]); }}>{one.number}, {formatDate(one.date)}, {one.printName}</Button>)}</div>
        </div>
      )}
      {isSale && (
        <fieldset className="border-t pt-4">
          <legend className="sr-only">Open with full refund</legend>
          <p className="text-sm font-medium text-navy" aria-hidden="true">Open with full refund</p>
          <CheckField label="Check all" checked={full.length === SERVICES.length} onChange={(on) => setFull(on ? SERVICES : [])} />
          <div className="flex flex-wrap gap-x-5">{SERVICES.map((service) => <CheckField key={service} label={SERVICE_NAMES[service]} checked={full.includes(service)} onChange={(on) => setFull(on ? [...full, service] : full.filter((one) => one !== service))} />)}</div>
        </fieldset>
      )}
      <div className="flex justify-end"><Button type="submit" disabled={find.isPending}>Continue</Button></div>
    </form>
  );
}

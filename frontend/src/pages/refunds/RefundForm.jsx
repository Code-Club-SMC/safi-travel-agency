import { useQuery } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { DataTable } from '@/components/DataTable';
import { ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { StepForm } from '@/components/StepForm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useRefundPrices } from '@/hooks/usePrices';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { asChoices } from '@/lib/invoices';
import { REFUND_TYPES, rowBody, rowOf } from '@/lib/refunds';
import { paxNames, SERVICE_FORMS, SERVICE_NAMES } from '@/lib/serviceForms';
import { cn } from '@/lib/utils';
import { RefundRow } from '@/pages/refunds/RefundRow';
import { StartRefund } from '@/pages/refunds/StartRefund';

// The refund of a sale invoice. A new one gets the invoice and the first answers in its address.
export function RefundForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const saleId = id ? '' : params.get('invoice');
  const saved = useQuery({ queryKey: ['invoices', 'refund', id], queryFn: () => api(`/refunds/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const found = useQuery({ queryKey: ['invoices', 'refund sale', saleId], queryFn: () => api(`/refunds/sale/${saleId}`), enabled: Boolean(saleId), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const options = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  const title = id ? `Edit ${saved.data?.number ?? 'refund'}` : 'Add refund invoice';
  if (!id && !saleId) return <Page title={title}><div className="max-w-4xl"><StartRefund /></div></Page>;
  const failed = [saved, found, ledger, options].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  const sale = saved.data?.sale ?? found.data;
  if (!sale || !ledger.data || !options.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v ?? saleId} {...{ refund: saved.data, sale, ledger: ledger.data, options: options.data, params }} /></Page>;
}

function Form({ refund, sale, ledger, options, params }) {
  const navigate = useNavigate();
  const can = useCan();
  const money = useMoney();
  const precisionOf = (code) => ledger.currencies.find((one) => one.code === code)?.precision ?? 2;
  const bookingOf = (id) => sale.bookings.find((one) => one._id === id);
  const digitsOf = ({ booking }) => { const { block, currency } = bookingOf(booking); return { customer: precisionOf(sale.customer.currency), supplier: block ? 2 : precisionOf(currency) }; };
  const newRow = (booking, own) => rowOf(booking, sale.passengers, digitsOf({ booking: booking._id }), own);
  const base = useForm(() => {
    const full = (params.get('full') ?? '').split(',');
    return refund
      ? { type: refund.type, date: refund.date, adjustmentDate: refund.adjustmentDate === refund.date ? '' : refund.adjustmentDate, remarks: refund.remarks, reason: '', rows: refund.form.filter((row) => bookingOf(row.booking)).map((row) => newRow(bookingOf(row.booking), row)) }
      : { type: REFUND_TYPES.includes(params.get('type')) ? params.get('type') : 'Issue', date: params.get('date') || today(), adjustmentDate: params.get('adjustmentDate') ?? '', remarks: '', reason: '', rows: sale.bookings.filter((one) => full.includes(one.service) && !one.isAllRefunded).map((one) => newRow(one)) };
  });
  const { values, errors } = base;
  const [editing, setEditing] = useState(null);
  const prices = useRefundPrices(values.rows, digitsOf, refund?._id);
  const isPosted = refund?.state === 'posted';
  const canPost = can('refund-posting:update');
  const save = useSave({
    success: refund ? `${refund.number} saved` : 'Refund saved', refresh: VOUCHER_REFRESH, form: base,
    onDone: (answer) => navigate(`/refund-invoices/${answer._id}`, { viewTransition: true, replace: true }),
  });
  const submit = (post) => save.mutate({
    path: refund ? `/refunds/${refund._id}` : '/refunds', method: refund ? 'PUT' : 'POST',
    body: { version: refund?.__v, reason: values.reason, post, type: values.type, date: values.date, adjustmentDate: values.adjustmentDate, remarks: values.remarks, invoice: sale._id, rows: values.rows.map((row) => rowBody(row, digitsOf(row), {})) },
  });
  function change(rows) {
    base.set('rows', rows);
    setEditing(null);
  }
  const placeOf = (booking) => values.rows.findIndex((row) => row.booking === booking._id);
  const amountOf = (side) => (booking) => {
    const place = placeOf(booking);
    if (place < 0) return <span className="text-muted-foreground">{money(booking.totals[side].companyNet)}</span>;
    const { data, error } = prices[place];
    return error ? <span className="text-destructive">{error.message}</span> : data ? money(data.totals[side].companyNet) : '…';
  };
  const columns = [
    { label: 'Number', className: 'whitespace-nowrap', value: (booking) => values.rows[placeOf(booking)]?.number || booking.number || SERVICE_NAMES[booking.service] },
    { label: 'Pax name', value: (booking) => paxNames(booking, sale.passengers) },
    { label: 'Issue status', value: (booking) => booking.status },
    { label: 'Issue date', value: (booking) => formatDate(booking.issueDate) },
    { label: 'Customer total', className: 'text-right', value: amountOf('customer') },
    { label: 'Supplier total', className: 'text-right', value: amountOf('supplier') },
    {
      label: 'Status', value: (booking) => {
        const isRefund = placeOf(booking) >= 0;
        return <><span className={cn('font-semibold', isRefund ? 'text-signal' : 'text-navy')}>{isRefund ? 'Refund' : 'Invoice'}</span>{(booking.isAllRefunded || booking.isPartRefunded) && <span className="block text-muted-foreground">{booking.isAllRefunded ? 'Refunded before' : 'Part refunded before'}</span>}</>;
      },
    },
    {
      label: 'Actions', className: 'py-1', value: (booking) => {
        const place = placeOf(booking);
        const edit = place < 0 ? `Refund ${booking.name}` : `Edit the refund of ${booking.name}`;
        return (
          <div className="-ml-2 flex">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={edit} title={edit} disabled={booking.isAllRefunded && place < 0} onClick={() => setEditing({ booking, row: values.rows[place] ?? newRow(booking) })}><Pencil className="text-primary" /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Take ${booking.name} off this refund`} title="Take it off this refund" disabled={place < 0} onClick={() => change(values.rows.filter((_, index) => index !== place))}><Trash2 className="text-destructive" /></Button>
          </div>
        );
      },
    },
  ];
  const total = (side) => prices.reduce((sum, { data }) => sum + (data?.totals[side].companyNet ?? 0), 0);
  const services = Object.keys(SERVICE_NAMES).map((service) => [service, sale.bookings.filter((one) => one.service === service)]).filter(([, list]) => list.length);
  const rowErrors = Object.entries(errors).filter(([name]) => name.startsWith('rows')).map(([, message]) => message);
  const steps = [
    {
      title: 'General information', description: `For ${sale.customer.name}. Issue or Pending is only a label: posting decides what counts.`,
      check: () => {
        const problems = missing(values, { type: 'Refund type', date: 'Refund date' });
        if (values.date && values.date < sale.date) problems.date = `${sale.number} is dated ${formatDate(sale.date)}. A refund cannot be earlier.`;
        return problems;
      },
      content: (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <TextField form={{ values: { number: refund?.number ?? '' }, errors: {}, set() {} }} name="number" label="Refund number" required disabled placeholder="Given when you save" />
          <SelectField form={base} name="type" label="Refund type" required options={asChoices(REFUND_TYPES)} />
          <TextField form={base} name="date" label="Refund date" type="date" required />
          <TextField form={base} name="adjustmentDate" label="Refund adjustment date" type="date" hint="The date in the ledger. Leave empty to use the refund date." />
          <TextField form={{ values: { against: 'Sale invoice' }, errors: {}, set() {} }} name="against" label="Refund against" required disabled />
          <div className="text-sm">
            <p className="font-medium text-navy">Sale invoice</p>
            <p className="mt-2.5"><Link to={`/sale-invoices/${sale._id}`} className="text-primary underline-offset-4 hover:underline">{sale.number}</Link>, {formatDate(sale.date)}, {money(sale.total)}</p>
          </div>
          <TextField form={base} name="remarks" label="Remarks" multiline maxLength={500} className="sm:col-span-2 xl:col-span-3" />
        </div>
      ),
    },
    {
      title: 'Bookings', description: 'Open a booking with the pencil to refund it. The bin takes it off this refund. Grey totals are those of the sale.',
      check: () => (values.rows.length ? {} : { rows: 'Choose at least one booking to refund.' }),
      content: (
        <>
          {!services.length && <p className="border-y py-8 text-muted-foreground">There is nothing on this invoice that can be refunded.</p>}
          {services.map(([service, list]) => (
            <section key={service} className="mb-8 last:mb-0">
              <h3 className="mb-1 font-semibold text-navy">{SERVICE_FORMS[service]?.title ?? 'Tickets'}</h3>
              <DataTable caption={SERVICE_FORMS[service]?.title ?? 'Tickets'} rows={list} columns={columns} />
            </section>
          ))}
          {[...new Set(rowErrors)].map((message) => <p key={message} role="alert" className="mt-3 text-sm text-destructive">{message}</p>)}
        </>
      ),
    },
    {
      title: 'Summary', description: 'What this refund gives back, after everything that is kept.',
      check: () => ((isPosted || errors.reason) && !values.reason.trim() ? { reason: 'Write the reason. It is kept in the history.' } : {}),
      content: (
        <div className="flex flex-col gap-6">
          <dl className="grid w-full max-w-sm grid-cols-2 gap-y-2">
            <dt>To the customer</dt><dd className="text-right font-semibold text-navy">{money(total('customer'))}</dd>
            <dt>From the supplier</dt><dd className="text-right font-semibold text-navy">{money(total('supplier'))}</dd>
            <dt className="border-t pt-2">Difference</dt><dd className="border-t pt-2 text-right font-semibold text-navy">{money(total('supplier') - total('customer'))}</dd>
          </dl>
          {isPosted && <p>This refund is posted. Saving cancels the old ledger entry of each changed booking and posts the corrected one.</p>}
          {(refund || errors.reason) && <ReasonField form={base} required={isPosted} />}
        </div>
      ),
    },
  ];
  return (
    <>
      <StepForm
        steps={steps} form={base} cancelTo={refund ? `/refund-invoices/${refund._id}` : '/refund-invoices'} pending={save.isPending}
        saveLabel={isPosted ? 'Save correction' : canPost ? 'Save and post' : 'Save draft'} onSave={() => submit(canPost && !isPosted)}
        second={isPosted || !canPost ? undefined : { label: 'Save draft', onSave: () => submit(false) }}
      />
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
          {editing && <RefundRow {...editing} sale={sale} options={options} company={ledger.currency} digits={digitsOf(editing.row)} except={refund?._id} onClose={() => setEditing(null)} onSave={(row) => change(placeOf(editing.booking) < 0 ? [...values.rows, row] : values.rows.map((one) => (one.booking === row.booking ? row : one)))} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable, Pagination } from '@/components/DataTable';
import { SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { missing, useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, today } from '@/lib/format';

const asChoices = (values) => values.map((value) => ({ value, label: value }));
const EMPTY = { from: `${today().slice(0, 8)}01`, to: '', kind: 'Sale', type: '', number: '' };

export function EmailInvoices() {
  const can = useCan();
  const money = useMoney();
  const queryClient = useQueryClient();
  const form = useForm(EMPTY);
  const mail = useForm({ format: 'Invoice net' });
  const [wanted, setWanted] = useState(null); // the filters in force
  const [view, setView] = useState({ page: 1, size: 25 });
  const [ticked, setTicked] = useState([]); // rows
  const [asking, setAsking] = useState(false);
  const [problems, setProblems] = useState([]);
  const list = useQuery({ queryKey: ['email-invoices', wanted, view], queryFn: () => api(`/email-invoices?${new URLSearchParams({ ...wanted, ...view })}`), enabled: Boolean(wanted), placeholderData: keepPreviousData });
  const send = useMutation({
    mutationFn: () => api('/email-invoices', { method: 'POST', body: { ids: ticked.map((row) => row._id), kind: wanted.kind, format: mail.values.format } }),
    onSuccess: ({ results, left }) => {
      const failed = results.filter((one) => one.problem);
      const count = results.length - failed.length;
      setAsking(false);
      setTicked(ticked.filter((row) => !results.some((one) => one._id === row._id && !one.problem)));
      setProblems([...failed.map((one) => `${one.number}: ${one.problem}`), ...(left ? [`${left} more were not tried, because they would fail in the same way.`] : [])]);
      if (count) toast.success(`${count} ${count === 1 ? 'invoice' : 'invoices'} sent`);
      if (failed.length) toast.error(`${failed.length + left} could not be sent. The reasons are above the list.`);
      queryClient.invalidateQueries({ queryKey: ['email-invoices'] });
    },
    onError: (error) => { setAsking(false); if (error.status !== 401) toast.error(error.message); },
  });

  function filter(event) {
    event.preventDefault();
    const { values } = form;
    const wrong = missing(values, { from: 'From date', kind: 'Invoice type' });
    if (values.to && values.from > values.to) wrong.to = 'The To date must be the same as or after the From date.';
    if (Object.keys(wrong).length) return form.fail(wrong);
    setTicked([]);
    setProblems([]);
    setView({ ...view, page: 1 });
    return setWanted({ ...values, type: values.kind === 'Sale' ? values.type : '' });
  }
  const rows = list.data?.rows ?? [];
  const isTicked = (row) => ticked.some((one) => one._id === row._id);
  const tick = (list, on) => setTicked([...ticked.filter((one) => !list.some((row) => row._id === one._id)), ...(on ? list : [])]);
  const withoutEmail = ticked.filter((row) => !row.email).length;
  const tooMany = ticked.length > 50;
  const columns = [
    { label: 'Tick', value: (row) => <Checkbox aria-label={`Tick ${row.number}`} checked={isTicked(row)} onCheckedChange={(on) => tick([row], on === true)} className="border-input" /> },
    { label: 'Branch code', value: (row) => row.branchCode },
    { label: 'Invoice no.', className: 'whitespace-nowrap', value: (row) => <>{row.number}<span className="block text-muted-foreground">{formatDate(row.date)}</span></> },
    { label: 'Customer', value: (row) => <>{row.customer}<span className={row.email ? 'block text-muted-foreground' : 'block text-signal'}>{row.email || 'No email address'}</span></> },
    { label: 'Invoice status', value: (row) => row.status },
    { label: 'Invoice total', className: 'text-right whitespace-nowrap', value: (row) => money(row.amount) },
    { label: 'Last sent', value: (row) => row.sentAt && <span className="whitespace-nowrap">{formatDateTime(row.sentAt)}<span className="block text-muted-foreground">{row.sentTo}</span></span> },
  ];
  return (
    <Page title="Email invoices">
      <form noValidate onSubmit={filter} className="mb-6 border-b pb-6">
        <div className="mb-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-5">
          <TextField form={form} name="from" label="From date" type="date" required />
          <TextField form={form} name="to" label="To date" type="date" />
          <SelectField form={form} name="kind" label="Invoice type" required options={asChoices(['Sale', 'Refund'])} />
          {form.values.kind === 'Sale' && <SelectField form={form} name="type" label="Booking or quotation" emptyLabel="Both" options={asChoices(['Booking', 'Quotation'])} />}
          <TextField form={form} name="number" label="Invoice number" maxLength={50} />
        </div>
        <Button type="submit">Filter</Button>
      </form>
      {problems.length > 0 && (
        <div role="alert" className="appear mb-5 rounded-md border border-destructive p-3 text-sm">
          <p className="font-semibold text-destructive">These were not sent</p>
          <ul className="mt-1 list-disc pl-5">{problems.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      )}
      {!wanted ? <p className="border-y py-8 text-muted-foreground">Choose the dates and press Filter to see the invoices.</p> : list.error ? <LoadError error={list.error} retry={list.refetch} /> : !list.data ? <Loading /> : (
        <>
          {rows.length > 0 && can('email-invoices:create') && (
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <SelectField form={mail} name="format" label="Format" required options={asChoices(['Invoice net', 'Gross invoice'])} className="w-48" />
              <Button variant="outline" onClick={() => tick(rows, !rows.every(isTicked))}>{rows.every(isTicked) ? 'Untick this page' : 'Tick this page'}</Button>
              <Button variant="outline" disabled={!ticked.length} onClick={() => setTicked([])}>Cancel</Button>
              <Button disabled={withoutEmail === ticked.length || tooMany} onClick={() => setAsking(true)}><Mail /> Send{ticked.length > 0 && ` ${ticked.length}`}</Button>
            </div>
          )}
          {ticked.length > 0 && withoutEmail === ticked.length && <p role="alert" className="mb-3 text-sm text-destructive">None of the ticked customers has an email address. Add one to a contact on the customer form.</p>}
          {tooMany && <p role="alert" className="mb-3 text-sm text-destructive">Send at most 50 invoices at a time.</p>}
          <DataTable caption="Invoices to send" rows={rows} firstNumber={(view.page - 1) * view.size + 1} columns={columns} empty="No invoice matches these filters." />
          <Pagination {...view} total={list.data.total} onChange={(next) => setView({ ...view, ...next })} />
          <p className="mt-4 text-sm text-muted-foreground">The email goes to the first email address among the contacts of the customer. The subject, the text and the mail account come from the email setting of your user. {can('customers:update') && <Link to="/customers" className="text-primary underline underline-offset-4">Customers</Link>}</p>
        </>
      )}
      <ConfirmDialog
        open={asking} onClose={() => setAsking(false)} destructive={false} pending={send.isPending} confirmLabel={send.isPending ? 'Sending…' : 'Send'}
        title={`Send ${ticked.length} ${ticked.length === 1 ? 'invoice' : 'invoices'} by email?`}
        description={`${ticked.length - withoutEmail} will go to customers now, and an email cannot be taken back.${withoutEmail ? ` ${withoutEmail} ${withoutEmail === 1 ? 'has' : 'have'} no email address and will not be sent.` : ''}`}
        onConfirm={() => send.mutate()}
      />
    </Page>
  );
}

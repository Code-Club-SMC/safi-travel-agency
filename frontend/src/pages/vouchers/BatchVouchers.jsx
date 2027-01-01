import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable, Pagination } from '@/components/DataTable';
import { TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useForm } from '@/hooks/useForm';
import { useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const VOUCHER_PAGES = {
  post: {
    title: 'Voucher posting', button: 'Post', done: 'posted', right: 'voucher-posting:update', filter: { state: 'draft' },
    intro: 'Drafts that are not in the ledger yet.', empty: 'There are no drafts to post.', question: 'Each voucher is posted on its own, so one that fails does not stop the others.',
  },
  unpost: {
    title: 'Voucher unposting', button: 'Unpost', done: 'unposted', right: 'voucher-unposting:update', filter: { state: 'posted', locked: 'no' }, needsReason: true,
    intro: 'Posted vouchers that are not locked. Unposting makes them drafts again.', empty: 'There are no posted vouchers to unpost.', question: 'Their ledger entries are cancelled by reversals, and both stay in the history.',
  },
  delete: {
    title: 'Voucher delete', button: 'Delete', done: 'deleted', right: 'voucher-delete:delete', filter: { locked: 'no' }, needsReason: true, destructive: true,
    intro: 'Drafts and posted vouchers that are not locked.', empty: 'There are no vouchers to delete.', question: 'They keep their numbers and history, and can only be viewed afterwards. Posted ones are cancelled in the ledger by reversals.',
  },
};

export const BatchVouchers = ({ action }) => (
  <BatchPage
    {...VOUCHER_PAGES[action]}
    action={action}
    path="/vouchers"
    what="voucher"
    filters={{ from: '', to: '', number: '' }}
    fields={(form) => <TextField form={form} name="number" label="Voucher no." />}
    linkOf={(voucher) => `/journal-vouchers/${voucher._id}`}
    amount={{ label: 'Total', of: (voucher) => voucher.total }}
  />
);

// A page that does one thing to many vouchers or receipts. `path` is their address on the server, `filters` the empty filters,
// `more` are columns before the amount, `fields(form)` draws those after the dates, and `ready(values)` returns what is still missing before the list can load.
export function BatchPage({ action, title, button, done, right, filter, needsReason, destructive = false, intro, empty, question, path, what, filters: NO_FILTERS, fields, linkOf, amount, numberLabel = 'Voucher number', dateLabel = 'Date', more = [], ready = () => ({}) }) {
  const can = useCan();
  const money = useMoney();
  const queryClient = useQueryClient();
  const form = useForm(NO_FILTERS);
  const [view, setView] = useState({ ...NO_FILTERS, page: 1, size: 25 });
  const [ticked, setTicked] = useState([]); // the vouchers themselves, so ticks survive a change of page
  const [asking, setAsking] = useState({ open: false, count: 0 }); // the count stays while the question closes
  const stopAsking = () => setAsking((now) => ({ ...now, open: false }));
  const [results, setResults] = useState([]);
  const isReady = !Object.keys(ready(view)).length;
  const { data, error, refetch } = useQuery({ queryKey: [path.slice(1), 'batch', action, view], queryFn: () => api(`${path}?${new URLSearchParams({ ...view, ...filter })}`), placeholderData: keepPreviousData, enabled: isReady });

  const run = useMutation({
    mutationFn: (reason) => api(`${path}/batch/${action}`, { method: 'POST', body: { reason, items: ticked.map((voucher) => ({ id: voucher._id, version: voucher.__v, number: voucher.number, opening: voucher.opening })) } }),
    onSuccess: async (answer) => {
      const failed = answer.filter((item) => !item.done).length;
      setResults(answer);
      setTicked([]);
      stopAsking();
      await Promise.all(VOUCHER_REFRESH.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      if (failed) toast.warning(`${answer.length - failed} ${done}, ${failed} not ${done}. The reasons are listed on the page.`);
      else toast.success(`${answer.length} ${answer.length === 1 ? what : `${what}s`} ${done}`);
    },
    onError: (problem) => { if (problem.status !== 401) toast.error(problem.message); },
  });

  function applyFilters(event) {
    event.preventDefault();
    const { from, to } = form.values;
    const problems = { ...ready(form.values), ...(from && to && from > to && { to: 'The end date must be the same as or after the start date.' }) };
    if (Object.keys(problems).length) return form.fail(problems);
    setTicked([]);
    return setView({ ...view, ...form.values, page: 1 });
  }
  function reset() {
    form.setValues(NO_FILTERS);
    form.fail({});
    setTicked([]);
    setView({ ...view, ...NO_FILTERS, page: 1 });
  }

  const rows = data?.rows ?? [];
  const isTicked = (voucher) => ticked.some((item) => item._id === voucher._id);
  const others = ticked.filter((item) => !rows.some((voucher) => voucher._id === item._id));
  const allTicked = rows.length > 0 && rows.every(isTicked);
  const columns = [
    { label: 'Tick', value: (voucher) => <Checkbox aria-label={`Tick ${voucher.number}`} checked={isTicked(voucher)} disabled={!can(right)} onCheckedChange={(on) => setTicked(on ? [...ticked, voucher] : ticked.filter((item) => item._id !== voucher._id))} className="border-input" /> },
    { label: numberLabel, value: (voucher) => <Link to={linkOf(voucher)} className="text-primary underline-offset-4 hover:underline">{voucher.number}</Link> },
    { label: dateLabel, value: (voucher) => formatDate(voucher.date) },
    ...more,
    { label: amount.label, className: 'text-right', value: (voucher) => money(amount.of(voucher)) },
  ];
  return (
    <Page title={title}>
      <p className="mb-5 text-sm text-muted-foreground">{intro}</p>
      <form noValidate onSubmit={applyFilters} className="mb-6 border-b pb-6">
        <div className="mb-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <TextField form={form} name="from" label="Start date" type="date" />
          <TextField form={form} name="to" label="End date" type="date" />
          {fields(form)}
        </div>
        <div className="flex gap-2">
          <Button type="submit">Filter</Button>
          <Button type="button" variant="outline" onClick={reset}>Reset</Button>
        </div>
      </form>
      {!isReady ? null : error ? <LoadError error={error} retry={refetch} /> : !data ? <Loading /> : (
        <>
          {rows.length > 0 && can(right) && (
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={allTicked} onCheckedChange={(on) => setTicked(on ? [...others, ...rows] : others)} className="border-input" /> Tick all on this page</label>
              <Button variant={destructive ? 'destructive' : 'default'} disabled={!ticked.length} onClick={() => setAsking({ open: true, count: ticked.length })}>{button}{ticked.length > 0 && ` ${ticked.length}`}</Button>
            </div>
          )}
          <DataTable columns={columns} rows={rows} firstNumber={(view.page - 1) * view.size + 1} caption={title} empty={Object.keys(NO_FILTERS).some((name) => view[name]) ? `No ${what} matches these filters.` : empty} />
          <Pagination page={view.page} size={view.size} total={data.total} onChange={(change) => setView({ ...view, ...change })} />
        </>
      )}
      {results.length > 0 && (
        <div className="appear mt-10" role="status">
          <Section title="Result">
            <ul className="max-w-3xl">
              {results.map((item) => (
                <li key={item.number} className="flex items-start gap-3 border-b py-2 text-sm">
                  {item.done ? <CircleCheck className="size-5 shrink-0 text-primary" aria-label="Done" /> : <CircleX className="size-5 shrink-0 text-destructive" aria-label="Failed" />}
                  <span className="shrink-0 font-semibold">{item.number}</span>
                  <span>{item.message || `${what[0].toUpperCase()}${what.slice(1)} ${done}.`}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}
      <ConfirmDialog open={asking.open} onClose={stopAsking} title={`${button} ${asking.count} ${asking.count === 1 ? what : `${what}s`}?`} description={question} confirmLabel={button} destructive={destructive} reason={needsReason ? 'required' : undefined} pending={run.isPending} onConfirm={(reason) => run.mutate(reason ?? '')} />
    </Page>
  );
}

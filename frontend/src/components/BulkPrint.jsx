import { useMutation, useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { Slider } from 'radix-ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { DataTable, Pagination } from '@/components/DataTable';
import { SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useForm } from '@/hooks/useForm';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const MOST = 100;

// Prints many posted documents one after another, each on a page of its own.
// `name` is the report on the server, `what` names one document, `filters` are the empty values of its own filters, `children(form)` draws those filters, and `paper(document)` draws one document.
export function BulkPrint({ title, name, what, filters, columns, paper, className, children }) {
  const start = { from: '', to: '', sort: 'Descending', search: '', ...filters };
  const [documents, setDocuments] = useState(null);
  const [wanted, setWanted] = useState(start);
  if (!documents) return <Page title={title}><Choose title={title} name={name} what={what} start={start} columns={columns} wanted={wanted} setWanted={setWanted} onReady={setDocuments}>{children}</Choose></Page>;
  return (
    <Page title={title} actions={<><Button size="sm" onClick={() => window.print()}>Print {documents.length}</Button><Button size="sm" variant="ghost" onClick={() => setDocuments(null)}>Back to the list</Button></>}>
      {documents.map((document) => <div key={document._id} className={cn('print-upright mx-auto mb-8 max-w-4xl border p-6 text-sm print:mb-0 print:max-w-none print:break-after-page print:border-0 print:p-0', className)}>{paper(document)}</div>)}
    </Page>
  );
}

function Choose({ title, name, what, start, columns, children, wanted, setWanted, onReady }) {
  const form = useForm(wanted);
  const [view, setView] = useState({ page: 1, size: 25 });
  const [ticked, setTicked] = useState([]); // ids
  const [range, setRange] = useState([1, 1]);
  const { data, error, refetch } = useQuery({ queryKey: ['report', name, wanted], queryFn: () => api(`/reports/${name}?${new URLSearchParams({ ...wanted, all: true })}`) });
  const load = useMutation({
    mutationFn: () => api(`/reports/${name}/documents`, { method: 'POST', body: { ids: ticked } }),
    onSuccess: onReady,
    onError: (problem) => { if (problem.status !== 401) toast.error(problem.message); },
  });

  function filter(values) {
    if (values.from && values.to && values.from > values.to) return form.fail({ to: 'The To date must be the same as or after the From date.' });
    setTicked([]);
    setRange([1, 1]);
    setView({ ...view, page: 1 });
    return setWanted({ ...values, search: values.search.trim() });
  }
  const rows = data?.rows ?? [];
  const last = Math.max(1, rows.length);
  const clamp = (value) => Math.min(last, Math.max(1, Number(value) || 1));
  const change = ([first, second]) => {
    setRange([first, second]);
    setTicked(rows.slice(first - 1, second).map((row) => row._id));
  };
  const tick = (id, on) => setTicked((ids) => (on ? [...ids, id] : ids.filter((one) => one !== id)));
  const shown = rows.slice((view.page - 1) * view.size, view.page * view.size);
  // A typed number counts when the box is left, and moves the other end along when it passes it.
  const typed = (index, value) => change(index ? [Math.min(range[0], value), value] : [value, Math.max(range[1], value)]);
  const box = (index, label) => (
    <Input
      key={`${index} ${range[index]}`}
      type="number"
      min={1}
      max={last}
      aria-label={label}
      defaultValue={range[index]}
      onBlur={(event) => { if (event.target.value !== String(range[index])) typed(index, clamp(event.target.value)); }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.target.blur(); }}
      className="w-20"
    />
  );
  const tooMany = ticked.length > MOST;
  return (
    <>
      <form noValidate onSubmit={(event) => { event.preventDefault(); filter(form.values); }} className="mb-6 border-b pb-6">
        <div className="mb-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <TextField form={form} name="from" label="From" type="date" />
          <TextField form={form} name="to" label="To" type="date" />
          {children(form)}
          <SelectField form={form} name="sort" label="Sort date" options={['Ascending', 'Descending'].map((value) => ({ value, label: value }))} />
          <TextField form={form} name="search" label="Search" type="search" placeholder="Number or name" />
        </div>
        <div className="flex gap-2"><Button type="submit">Filter</Button><Button type="button" variant="outline" onClick={() => { form.setValues(start); form.fail({}); filter(start); }}>Reset</Button></div>
      </form>
      {error ? <LoadError error={error} retry={refetch} /> : !data ? <Loading /> : (
        <>
          {rows.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex flex-1 basis-96 flex-wrap items-center gap-3 text-sm sm:flex-nowrap">
                <span className="shrink-0">Tick rows</span>
                {box(0, 'First row to tick')}
                <Slider.Root min={1} max={last} value={range} onValueChange={change} className="relative flex h-5 min-w-32 flex-1 touch-none items-center select-none">
                  <Slider.Track className="relative h-1.5 w-full rounded-full bg-muted"><Slider.Range className="absolute h-full rounded-full bg-primary" /></Slider.Track>
                  {['First', 'Last'].map((name) => <Slider.Thumb key={name} aria-label={`${name} row, slider`} className="block size-4 rounded-full border-2 border-primary bg-white outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />)}
                </Slider.Root>
                {box(1, 'Last row to tick')}
              </div>
              <Button variant="outline" disabled={!ticked.length} onClick={() => setTicked([])}>Untick all</Button>
              <Button disabled={!ticked.length || tooMany || load.isPending} onClick={() => load.mutate()}><FileText /> {load.isPending ? 'Preparing…' : `Report${ticked.length ? ` of ${ticked.length}` : ''}`}</Button>
            </div>
          )}
          {tooMany && <p role="alert" className="mb-3 text-sm text-destructive">Print at most {MOST} {what}s at a time. Choose a smaller range.</p>}
          <DataTable
            caption={title}
            rows={shown}
            firstNumber={(view.page - 1) * view.size + 1}
            empty={`No posted ${what} matches these filters.`}
            columns={[
              { label: 'Tick', value: (row) => <Checkbox aria-label={`Tick ${row.number}`} checked={ticked.includes(row._id)} onCheckedChange={(on) => tick(row._id, on === true)} className="border-input" /> },
              ...columns,
            ]}
          />
          <Pagination {...view} total={rows.length} onChange={(next) => setView({ ...view, ...next })} />
        </>
      )}
    </>
  );
}

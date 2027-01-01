import { useQuery } from '@tanstack/react-query';
import { CalendarX2, Eye, Pencil, Plus, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { SearchField } from '@/components/AccountField';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { useRates } from '@/components/ExchangeRates';
import { CheckField, ReasonField, TextField } from '@/components/Fields';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { optionsOf } from '@/lib/invoices';
import { formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';

const useBlockOptions = () => useQuery({ queryKey: ['pnr-blocks', 'options'], queryFn: () => api('/pnr-blocks/options') });

export function PnrBlocks() {
  const can = useCan();
  const columns = [
    { label: 'Title', value: (block) => <>{block.title}<span className="block text-muted-foreground">{block.number}</span></> },
    { label: 'Start date', value: (block) => formatDate(block.startDate) },
    { label: 'End date', value: (block) => formatDate(block.endDate) },
    { label: 'Purchase date', value: (block) => formatDate(block.purchaseDate) },
    { label: 'Seats free', className: 'text-right', value: (block) => `${block.free} of ${block.count}` },
    { label: 'Remarks', value: (block) => block.remarks },
    {
      label: 'Actions', className: 'py-1', value: (block) => (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/pnr-blocks/${block._id}`} viewTransition aria-label={`View ${block.title}`}><Eye className="text-primary" /></Link></Button>
          {can('pnr-blocks:update') && <Button variant="ghost" size="icon-sm" asChild><Link to={`/pnr-blocks/${block._id}/edit`} viewTransition aria-label={`Edit ${block.title}`}><Pencil className="text-primary" /></Link></Button>}
        </div>
      ),
    },
  ];
  return (
    <Page title="PNR blocks" actions={can('pnr-blocks:create') && <Button asChild><Link to="/pnr-blocks/add" viewTransition><Plus /> Add PNR block</Link></Button>}>
      <p className="mb-5 max-w-prose text-sm text-muted-foreground">Seats that the agency bought as a group. Their cost waits in the seat blocks account, and moves to the ticket cost when a seat is sold.</p>
      <SearchList name="pnr-blocks" searchLabel="Search title, PNR or sector" columns={columns} empty="There are no PNR blocks yet." />
    </Page>
  );
}

export function PnrBlockForm() {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['pnr-blocks', id], queryFn: () => api(`/pnr-blocks/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const options = useBlockOptions();
  const title = id ? `Edit ${saved.data?.title ?? 'PNR block'}` : 'Add PNR block';
  const failed = [saved, options].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !options.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><BlockForm key={saved.data?.__v} block={saved.data} options={options.data} /></Page>;
}

function BlockForm({ block, options }) {
  const navigate = useNavigate();
  const { data: ledger } = useLedger();
  const suppliers = !block || options.suppliers.some((one) => one._id === block.supplier._id) ? options.suppliers : [...options.suppliers, { ...block.supplier, currency: block.currency }];
  const digitsOf = (supplier) => options.currencies.find((one) => one.code === suppliers.find((item) => item._id === supplier)?.currency)?.precision ?? 2;
  const form = useForm(() => ({
    title: block?.title ?? '', startDate: block?.startDate ?? '', endDate: block?.endDate ?? '', vendor: block?.vendor._id ?? '', count: String(block?.count ?? ''), cost: block ? formatAmount(block.cost, 0, digitsOf(block.supplier._id)) : '', rate: rateText(block?.rate),
    purchaseDate: block?.purchaseDate ?? today(), pnr: block?.pnr ?? '', supplier: block?.supplier._id ?? '', mother: block?.mother?._id ?? '', sector: block?.sector ?? '', remarks: block?.remarks ?? '', beforeGoLive: block?.beforeGoLive ?? false, reason: '',
  }));
  const { values } = form;
  const rates = useRates(values.purchaseDate);
  const save = useSave({ success: block ? 'PNR block saved' : 'PNR block added', refresh: VOUCHER_REFRESH, form, onDone: (answer) => navigate(`/pnr-blocks/${block?._id ?? answer._id}`, { viewTransition: true, replace: Boolean(block) }) });
  const currency = suppliers.find((one) => one._id === values.supplier)?.currency;
  const isForeign = Boolean(ledger && currency && currency !== ledger.currency);
  const rate = values.rate || (isForeign ? rateText(rates?.rates[currency]) : '');

  function submit(event) {
    event.preventDefault();
    const problems = missing(values, { title: 'Title', startDate: 'Start date', endDate: 'End date', vendor: 'Airline', count: 'PNR group count', cost: 'Group cost', purchaseDate: 'Purchase date', pnr: 'GDS PNR', supplier: 'Supplier', sector: 'Sector', ...(block && { reason: 'Reason' }) });
    const cost = parseAmount(values.cost, digitsOf(values.supplier));
    if (!problems.count && !/^\d{1,4}$/.test(values.count.trim())) problems.count = 'Enter a whole number.';
    if (!problems.cost && cost === null) problems.cost = 'Enter an amount, like 1,500.50.';
    if (!problems.endDate && values.startDate > values.endDate) problems.endDate = 'The end date cannot be before the start date.';
    if (isForeign && !parseRate(rate)) problems.rate = `Enter what 1 ${currency} is worth in ${ledger.currency}.`;
    if (Object.keys(problems).length) return form.fail(problems);
    return save.mutate({ path: block ? `/pnr-blocks/${block._id}` : '/pnr-blocks', method: block ? 'PUT' : 'POST', body: { ...values, count: Number(values.count), cost, rate: isForeign ? parseRate(rate) : null, version: block?.__v } });
  }
  return (
    <form noValidate onSubmit={submit} className="max-w-5xl">
      <div className="mb-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <TextField form={form} name="title" label="Title" required maxLength={100} />
        <TextField form={form} name="startDate" label="Start date" type="date" required />
        <TextField form={form} name="endDate" label="End date" type="date" required hint="The last day that a seat can be sold." />
        <SearchField form={form} name="vendor" label="Airline" required options={optionsOf(options.vendors)} />
        <TextField form={form} name="count" label="PNR group count" required inputMode="numeric" hint="The number of seats." />
        <SearchField form={form} name="supplier" label="Supplier" required options={optionsOf(suppliers)} />
        <TextField form={form} name="cost" label={`Group cost${currency ? ` in ${currency}` : ''}`} required inputMode="decimal" hint="For all seats together." />
        {isForeign && <TextField form={{ ...form, values: { rate } }} name="rate" label="Exchange rate" required inputMode="decimal" hint={`${ledger.currency} for 1 ${currency}`} />}
        <TextField form={form} name="purchaseDate" label="Purchase date" type="date" required />
        <TextField form={form} name="pnr" label="GDS PNR" required maxLength={20} />
        <SearchField form={form} name="mother" label="Mother PNR" options={options.blocks.filter((one) => one._id !== block?._id).map((one) => ({ _id: one._id, code: one.pnr, title: one.title }))} emptyLabel="None" />
        <TextField form={form} name="sector" label="Sector" required maxLength={100} placeholder="LHE-JED-LHE" />
        <TextField form={form} name="remarks" label="Remarks" multiline maxLength={500} className="sm:col-span-2 lg:col-span-3" />
      </div>
      <CheckField label="Bought before go-live" checked={values.beforeGoLive} disabled={Boolean(block)} onChange={(on) => form.set('beforeGoLive', on)} error={form.errors.beforeGoLive} className="mb-2" />
      <p className="mb-6 max-w-prose text-sm text-muted-foreground">Tick this for a block from the old system. Its cost and what the supplier is owed are then in the opening balances, and are not entered again.</p>
      {block && <ReasonField form={form} required />}
      <div className="mt-8 flex justify-between border-t pt-4">
        <Button type="button" variant="outline" asChild><Link to={block ? `/pnr-blocks/${block._id}` : '/pnr-blocks'} viewTransition>Cancel</Link></Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save PNR block'}</Button>
      </div>
    </form>
  );
}

const SEAT_STATES = { free: 'Free', sold: 'Sold', returned: 'Given back', expired: 'Written off' };
export function PnrBlockView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const money = useMoney();
  const [asking, setAsking] = useState({ open: false }); // { open, title, question, fields, path, body, label }
  const { data: block, error, refetch } = useQuery({ queryKey: ['pnr-blocks', id], queryFn: () => api(`/pnr-blocks/${id}`) });
  const options = useBlockOptions();
  const close = () => setAsking((now) => ({ ...now, open: false }));
  const run = useSave({ success: 'PNR block saved', refresh: VOUCHER_REFRESH, onDone: close });
  const remove = useSave({ success: 'PNR block deleted', refresh: VOUCHER_REFRESH, onDone: () => navigate('/pnr-blocks', { viewTransition: true }) });
  if (error) return <Page title="PNR block"><LoadError error={error} retry={refetch} /></Page>;
  if (!block) return <Page title="PNR block"><Loading /></Page>;

  const free = block.seats.filter((seat) => seat.state === 'free' && !seat.keptFor).length;
  const mayChange = can('pnr-blocks:update') && block.state === 'posted';
  const digits = options.data?.currencies.find((one) => one.code === block.currency)?.precision ?? 2;
  const countField = { name: 'count', label: 'No. of seats', required: true, first: String(free), inputMode: 'numeric', hint: `${free} ${free === 1 ? 'seat is' : 'seats are'} free.` };
  const moves = {
    returned: { title: 'Give seats back to the supplier?', label: 'Give back', question: 'The supplier takes back their share of the cost, from the date below.', fields: [countField, { name: 'date', label: 'Given back on', type: 'date', required: true, first: today() }] },
    expired: {
      title: 'Write off seats that nobody bought?', label: 'Write off', question: 'Their share of the cost becomes an expense, from the date below.',
      fields: [countField, { name: 'date', label: 'Date', type: 'date', required: true, first: block.endDate, hint: 'The end date of the block, or a later one.' }, { name: 'ticketType', label: 'Ticket type', required: true, options: options.data?.ticketTypes.map((one) => ({ value: one._id, label: one.name })) ?? [], hint: 'It decides which cost account is used.' }],
    },
  };
  function confirm(reason, { count, ...answers }) {
    if (asking.isDelete) return remove.mutate({ path: `/pnr-blocks/${id}`, method: 'DELETE', body: { version: block.__v, reason } });
    return run.mutate({ path: `/pnr-blocks/${id}/${asking.path}`, method: 'POST', body: { version: block.__v, reason, ...asking.body, ...answers, ...(count !== undefined && { count: Number(count) }) } });
  }
  const facts = {
    Number: block.number, Status: block.state === 'deleted' && 'Deleted', Airline: block.vendor.name, Supplier: block.supplier.name, 'GDS PNR': block.pnr, Sector: block.sector, 'Start date': formatDate(block.startDate), 'End date': formatDate(block.endDate), 'Purchase date': formatDate(block.purchaseDate),
    Seats: `${block.count}, of which ${free} free`, 'Group cost': `${block.currency} ${formatAmount(block.cost, 0, digits)}`, 'In company currency': block.rate && money(block.companyCost), 'Exchange rate': rateText(block.rate), 'Mother PNR': block.mother?.title, Branch: block.branch.name, 'Bought before go-live': block.beforeGoLive && 'Yes', Remarks: block.remarks,
  };
  return (
    <Page
      title={block.title}
      actions={mayChange && (
        <>
          <Button asChild><Link to={`/pnr-blocks/${id}/edit`} viewTransition><Pencil /> Edit</Link></Button>
          <Button variant="outline" disabled={!free} onClick={() => setAsking({ open: true, path: 'move', body: { kind: 'returned' }, ...moves.returned })}><Undo2 /> Give back</Button>
          <Button variant="outline" disabled={!free} onClick={() => setAsking({ open: true, path: 'move', body: { kind: 'expired' }, ...moves.expired })}><CalendarX2 /> Write off</Button>
          {can('pnr-blocks:delete') && <Button variant="outline" onClick={() => setAsking({ open: true, isDelete: true, title: `Delete the PNR block ${block.title}?`, question: 'It keeps its number and history. Its ledger entry is cancelled by a reversal.', label: 'Delete PNR block' })}><Trash2 className="text-destructive" /> Delete</Button>}
        </>
      )}
    >
      <dl className="mb-10 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
      <Section title="Seats">
        <DataTable
          caption="Seats" rows={block.seats} rowKey={(seat) => seat.number} empty="This block has no seats."
          columns={[
            { label: 'Seat', value: (seat) => seat.number }, { label: 'Status', value: (seat) => SEAT_STATES[seat.state] },
            { label: 'Ticket', value: (seat) => seat.booking && <Link to={`/sale-invoices/${seat.booking.invoice._id}`} className="text-primary underline-offset-4 hover:underline">{seat.booking.number || 'No number yet'} on {seat.booking.invoice.number}</Link> },
            { label: 'Kept for', value: (seat) => seat.keptFor }, { label: 'Cost', className: 'text-right', value: (seat) => money(seat.cost) },
          ]}
        />
      </Section>
      {block.movements.length > 0 && (
        <Section title="Given back and written off">
          <DataTable
            caption="Seats given back and written off" rows={block.movements}
            columns={[
              { label: 'Date', value: (one) => formatDate(one.date) }, { label: 'What', value: (one) => (one.kind === 'returned' ? 'Given back' : `Written off to ${one.account?.title}`) }, { label: 'Seats', className: 'text-right', value: (one) => one.count }, { label: 'Amount', className: 'text-right', value: (one) => money(one.amount) }, { label: 'Reason', value: (one) => one.reason },
              { label: 'Actions', className: 'py-1', value: (one) => (one.undone ? 'Taken back' : mayChange && <Button variant="ghost" size="sm" onClick={() => setAsking({ open: true, path: `undo/${one._id}`, title: 'Take this back?', label: 'Take back', question: 'The seats are free again, and the ledger entry is cancelled by a reversal.' })}><RotateCcw /> Take back</Button>) },
            ]}
          />
        </Section>
      )}
      <Section title="History" description="Every change, with the old and new values. Nothing here can be removed."><History entries={block.history} /></Section>
      <Button variant="outline" asChild><Link to="/pnr-blocks" viewTransition>Back to PNR blocks</Link></Button>
      <ConfirmDialog open={asking.open} onClose={close} title={asking.title} description={asking.question} confirmLabel={asking.label} fields={asking.fields} destructive={Boolean(asking.isDelete)} reason="required" pending={run.isPending || remove.isPending} onConfirm={confirm} />
    </Page>
  );
}

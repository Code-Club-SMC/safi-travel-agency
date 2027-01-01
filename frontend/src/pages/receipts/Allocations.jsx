import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { SearchField } from '@/components/AccountField';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useForm } from '@/hooks/useForm';
import { useLedger, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { formatAmount, parseAmount } from '@/lib/money';
import { PARTIES } from '@/lib/parties';
import { cn } from '@/lib/utils';

const KIND_NAMES = { customer: 'Customer', supplier: 'Supplier', officer: 'Sales officer', staff: 'Staff' };

// Joins money that is already on an account to the documents it pays, without a new receipt.
export function Allocations() {
  const [address, setAddress] = useSearchParams();
  const party = address.get('party') ?? '';
  const options = useQuery({ queryKey: ['receipts', 'allocation-parties'], queryFn: () => api('/allocations/parties') });
  const { data, error, refetch } = useQuery({ queryKey: ['allocations', party], queryFn: () => api(`/allocations?party=${party}`), enabled: Boolean(party) });
  const { data: ledger } = useLedger();
  return (
    <Page title="Allocations">
      <p className="mb-5 max-w-prose text-sm text-muted-foreground">Use money that is already on an account, such as an advance or a credit note, to settle what is due. This never changes the balance.</p>
      {options.error ? <LoadError error={options.error} retry={options.refetch} /> : !options.data ? <Loading /> : (
        <SearchField form={{ values: { party }, errors: {}, set: (name, value) => setAddress({ party: value }) }} name="party" label="Customer, supplier, sales officer or staff" required className="mb-8 max-w-md" options={options.data.map((item) => ({ _id: item._id, code: KIND_NAMES[item.kind], title: item.name }))} />
      )}
      {!party ? null : error ? <LoadError error={error} retry={refetch} /> : !data || !ledger ? <Loading /> : <Party key={party} data={data} ledger={ledger} />}
    </Page>
  );
}

function Party({ data: { party, currency, items, allocations }, ledger }) {
  const can = useCan();
  const form = useForm({ amount: '', date: '' });
  const [chosen, setChosen] = useState({ debit: '', credit: '' });
  const [releasing, setReleasing] = useState(null);
  const [asking, setAsking] = useState(false);
  const { precision = 2 } = ledger.currencies.find((item) => item.code === currency) ?? {};
  const show = (amount) => formatAmount(amount, 0, precision);
  const keyOf = (item) => `${item.document} ${item.branch}`;
  const find = (side) => items.find((item) => item.side === side && keyOf(item) === chosen[side]);
  const [debit, credit] = [find('debit'), find('credit')];

  const save = useSave({ success: 'Amount settled', refresh: VOUCHER_REFRESH, form, onDone: () => { setChosen({ debit: '', credit: '' }); form.setValues({ amount: '', date: '' }); } });
  const release = useSave({ success: 'Allocation released', refresh: VOUCHER_REFRESH, onDone: () => setAsking(false) });
  function choose(side, item) {
    const next = { ...chosen, [side]: chosen[side] === keyOf(item) ? '' : keyOf(item) };
    setChosen(next);
    const [one, other] = ['debit', 'credit'].map((name) => items.find((row) => row.side === name && keyOf(row) === next[name]));
    form.set('amount', one && other ? show(Math.min(one.open, other.open)) : '');
  }
  function submit(event) {
    event.preventDefault();
    const amount = parseAmount(form.values.amount, precision);
    if (!debit || !credit) return form.fail({ amount: 'Choose one document in each of the two lists.' });
    if (!amount) return form.fail({ amount: 'Enter an amount above zero, like 1,500.50.' });
    if (amount > Math.min(debit.open, credit.open)) return form.fail({ amount: `At most ${show(Math.min(debit.open, credit.open))} can be settled between these two.` });
    const side = ({ document, branch }) => ({ document, branch });
    return save.mutate({ path: '/allocations', method: 'POST', body: { party: party._id, debit: side(debit), credit: side(credit), amount, date: form.values.date } });
  }

  const list = (side, title) => {
    const own = items.filter((item) => item.side === side);
    return (
      <div>
        <h3 className="mb-2 font-semibold">{title}</h3>
        {!own.length ? <p className="border-y py-6 text-sm text-muted-foreground">Nothing is open here.</p> : (
          <ul className="border-t text-sm">
            {own.map((item) => {
              const isChosen = chosen[side] === keyOf(item);
              return (
                <li key={keyOf(item)} className="border-b">
                  <button type="button" aria-pressed={isChosen} disabled={!can('allocations:create')} onClick={() => choose(side, item)} className={cn('flex w-full items-baseline justify-between gap-4 px-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', isChosen ? 'bg-secondary font-semibold text-navy' : 'hover:bg-muted')}>
                    <span>{item.number}{item.invoiceNumber && `, ${item.invoiceNumber}`}<span className="block font-normal text-muted-foreground">{item.typeName}, {formatDate(item.documentDate)}</span></span>
                    <span className="text-right whitespace-nowrap">{show(item.open)}{item.open !== item.original && <span className="block font-normal text-muted-foreground">of {show(item.original)}</span>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };
  const nameOfUs = PARTIES[party.kind].what;
  const columns = [
    { label: 'Counts from', value: (row) => formatDate(row.date) },
    { label: 'Used', value: (row) => row.credit.number },
    { label: 'Settled', value: (row) => row.debit.number },
    { label: 'Amount', className: 'text-right', value: (row) => <>{show(row.amount)}{row.adjustment > 0 && <span className="block text-muted-foreground">{show(row.adjustment)} of it discount or tax</span>}</> },
    { label: 'Posted as', value: (row) => row.numbers.join(', ') },
    { label: 'Made by', value: (row) => row.user },
    { label: 'Status', value: (row) => (row.released ? <>Released from {formatDate(row.released.date)}<span className="block text-muted-foreground">{row.released.reason}</span></> : 'In force') },
    { label: 'Actions', className: 'py-1', value: (row) => !row.released && !row.adjustment && can('allocations:delete') && <Button variant="outline" size="sm" onClick={() => { setReleasing(row); setAsking(true); }}>Release</Button> },
  ];
  return (
    <div className="appear">
      <Section title="Open documents" description={`Choose one on each side.${currency !== ledger.currency ? ` Amounts are in ${currency}.` : ''}`}>
        <div className="grid gap-8 lg:grid-cols-2">{list('debit', `The ${nameOfUs} owes us`)}{list('credit', `We owe the ${nameOfUs}`)}</div>
        {can('allocations:create') && (
          <form noValidate onSubmit={submit} className="mt-6 grid items-start gap-5 rounded-md bg-muted p-4 sm:grid-cols-3">
            <TextField form={form} name="amount" label="Amount to settle" required inputMode="decimal" />
            <TextField form={form} name="date" label="Counts from" type="date" hint="Leave empty for the first day that both documents exist." />
            <Button type="submit" disabled={save.isPending} className="w-fit sm:mt-5.5">{save.isPending ? 'Saving…' : 'Settle'}</Button>
          </form>
        )}
      </Section>
      <Section title="Allocations" description="What settled what, newest first. Released ones stay in the list.">
        <DataTable caption="Allocations" rows={allocations} columns={columns} empty="Nothing has been settled yet." />
      </Section>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Release ${releasing?.credit.number} from ${releasing?.debit.number}?`}
        description="Both documents are open again. The balance stays the same."
        confirmLabel="Release"
        destructive={false}
        reason="required"
        pending={release.isPending}
        onConfirm={(reason) => release.mutate({ path: `/allocations/${releasing._id}/release`, method: 'POST', body: { version: releasing.__v, reason } })}
      />
    </div>
  );
}

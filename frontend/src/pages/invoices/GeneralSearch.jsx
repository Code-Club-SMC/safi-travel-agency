import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AccountField, SearchField } from '@/components/AccountField';
import { DataTable, Pagination } from '@/components/DataTable';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useForm } from '@/hooks/useForm';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { optionsOf } from '@/lib/invoices';
import { formatAmount, parseAmount } from '@/lib/money';

const EMPTY = { from: '', to: '', pax: '', passport: '', printName: '', customer: '', supplier: '', pnr: '', number: '', ticket: '', vendor: '', sector: '', account: '', remarks: '', type: '', posting: '', reference: '', cheque: '', amountFrom: '', amountTo: '', invoices: true, refunds: true };
const ADDRESS = { invoice: '/sale-invoices', receipt: '/receipts', voucher: '/journal-vouchers', refund: '/refund-invoices', 'Opening refund': '/opening-refunds' };
const STATES = { draft: 'Draft', posted: 'Posted', bounced: 'Bounced' };

export function GeneralSearch() {
  const money = useMoney();
  const [address, setAddress] = useSearchParams(); // the search lives in the address, so Back returns to the results
  const applied = Object.fromEntries(address);
  const form = useForm(() => ({
    ...EMPTY, ...applied, ...(address.size && { invoices: applied.invoices === 'true', refunds: applied.refunds === 'true' }),
    ...Object.fromEntries(['amountFrom', 'amountTo'].filter((name) => applied[name]).map((name) => [name, formatAmount(Number(applied[name]))])),
  }));
  const [view, setView] = useState({ page: 1, size: 10 });
  const ledger = useLedger();
  const options = useQuery({ queryKey: ['invoices', 'options'], queryFn: () => api('/invoices/options') });
  const types = useQuery({ queryKey: ['general-search', 'options'], queryFn: () => api('/general-search/options') });
  const found = useQuery({ queryKey: ['invoices', 'search', applied], queryFn: () => api(`/general-search?${address}`), enabled: address.size > 0 });
  const failed = [ledger, options, types].find((query) => query.error);
  if (failed) return <Page title="General search"><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if (!ledger.data || !options.data || !types.data) return <Page title="General search"><Loading /></Page>;

  function search(event) {
    event.preventDefault();
    const { values } = form;
    const problems = {};
    const amounts = Object.fromEntries(['amountFrom', 'amountTo'].map((name) => {
      const amount = values[name] && parseAmount(values[name]);
      if (amount === null) problems[name] = 'Enter an amount, like 1,500.50.';
      return [name, amount];
    }));
    if (values.from && values.to && values.from > values.to) problems.to = 'The To date must be the same as or after the From date.';
    if (Object.keys(problems).length) return form.fail(problems);
    setView({ ...view, page: 1 });
    return setAddress(Object.fromEntries(Object.entries({ ...values, ...amounts }).filter(([, value]) => value !== '').map(([name, value]) => [name, String(value)])));
  }
  const reset = () => { form.setValues(EMPTY); form.fail({}); setAddress({}); };
  const text = (name, label, more) => <TextField form={form} name={name} label={label} maxLength={100} {...more} />;
  const pick = (name, label, list) => <SearchField form={form} name={name} label={label} options={optionsOf(list)} emptyLabel="All" />;
  const { rows = [], message } = found.data ?? {};
  return (
    <Page title="General search">
      <form noValidate onSubmit={search} className="mb-8 border-b pb-6">
        <div className="mb-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {text('from', 'From', { type: 'date' })}{text('to', 'To', { type: 'date' })}{text('pax', 'Pax name')}{text('passport', 'Passport number')}
          {text('printName', 'Print name')}{pick('customer', 'Customer', options.data.customers)}{pick('supplier', 'Supplier', options.data.suppliers)}{text('pnr', 'PNR')}
          {text('number', 'Transaction no.')}{text('ticket', 'Ticket number')}{pick('vendor', 'Airline', options.data.vendors)}{text('sector', 'Sector', { placeholder: 'LHE-DXB' })}
          <AccountField form={form} name="account" label="Account" accounts={ledger.data.accounts.filter((item) => !item.isControl)} emptyLabel="All" />
          {text('remarks', 'Remarks')}
          <SelectField form={form} name="type" label="Vouchers" emptyLabel="All" options={types.data.types.map((one) => ({ value: one._id, label: one.title }))} />
          <SelectField form={form} name="posting" label="Posting" emptyLabel="All" options={[{ value: 'posted', label: 'Posted' }, { value: 'draft', label: 'Not posted' }]} />
          {text('reference', 'Reference number')}{text('cheque', 'Cheque number')}{text('amountFrom', 'Amount from', { inputMode: 'decimal' })}{text('amountTo', 'Amount to', { inputMode: 'decimal' })}
        </div>
        <div className="mb-3 flex gap-x-8"><CheckField label="Invoices" checked={form.values.invoices} onChange={(on) => form.set('invoices', on)} /><CheckField label="Refund" checked={form.values.refunds} onChange={(on) => form.set('refunds', on)} /></div>
        <div className="flex gap-2"><Button type="submit"><Search /> Search</Button><Button type="button" variant="outline" onClick={reset}>Reset</Button></div>
      </form>
      {found.error && <LoadError error={found.error} retry={found.refetch} />}
      {found.isLoading && <Loading />}
      {found.data && (
        <div className="appear">
          {message && <p role="status" className="mb-4">{message}</p>}
          {(rows.length > 0 || !message) && (
            <DataTable
              caption="Results" rows={rows.slice((view.page - 1) * view.size, view.page * view.size)} firstNumber={(view.page - 1) * view.size + 1} empty="Nothing matches. Take a field away, or check the spelling."
              columns={[
                { label: 'Transaction no.', className: 'whitespace-nowrap', value: (row) => <Link to={`${ADDRESS[row.type] ?? ADDRESS[row.kind]}/${row._id}`} className="text-primary underline-offset-4 hover:underline">{row.number}</Link> }, { label: 'Branch', value: (row) => row.branch },
                { label: 'Type', value: (row) => <>{row.type}<span className="block text-muted-foreground">{STATES[row.state]}</span></> }, { label: 'Date', value: (row) => formatDate(row.date) }, { label: 'Customer', value: (row) => row.customer }, { label: 'Supplier', value: (row) => row.supplier }, { label: 'Amount', className: 'text-right', value: (row) => money(row.amount) },
              ]}
            />
          )}
          <Pagination {...view} total={rows.length} onChange={setView} />
        </div>
      )}
    </Page>
  );
}

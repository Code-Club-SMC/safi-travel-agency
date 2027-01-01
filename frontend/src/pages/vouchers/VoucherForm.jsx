import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AccountField, AccountName } from '@/components/AccountField';
import { ExchangeRates, readRates, useRates } from '@/components/ExchangeRates';
import { CheckField, ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, useMoney, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { today } from '@/lib/format';
import { convert, formatAmount, parseAmount, parseRate, rateText, totalOf } from '@/lib/money';
import { VoucherLines } from '@/pages/vouchers/VoucherLines';

const CHEQUE_STATUSES = ['Cleared', 'Processing', 'In transit'].map((status) => ({ value: status, label: status }));
const JOURNAL_KINDS = ['Journal', 'Credit note', 'Debit note']; // payments and receipts have their own pages

export function VoucherForm() {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['vouchers', id], queryFn: () => api(`/vouchers/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const title = id ? `Edit ${saved.data?.number ?? 'voucher'}` : 'Add journal voucher';
  const failed = [saved, ledger].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !ledger.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} voucher={saved.data} ledger={ledger.data} /></Page>;
}

function firstValues(voucher, ledger) {
  const text = (name, first = '') => voucher?.[name] ?? first;
  return {
    type: voucher?.type._id ?? ledger.voucherTypes.find((type) => type.standard === 'JV')?._id ?? '',
    date: text('date', today()),
    adjustmentDate: voucher && voucher.adjustmentDate !== voucher.date ? voucher.adjustmentDate : '',
    reference: text('reference'), ticketNumber: text('ticketNumber'), chequeNumber: text('chequeNumber'), chequeStatus: text('chequeStatus'), remarks: text('remarks'),
    // Empty until the user types one, so that they follow the date.
    branchRate: rateText(voucher?.branchRate), groupRate: rateText(voucher?.groupRate),
    closing: text('closing', false), reason: '',
    lines: (voucher?.lines ?? []).map(({ account, ...line }) => ({ ...line, account: account._id })),
  };
}

function Form({ voucher, ledger }) {
  const navigate = useNavigate();
  const can = useCan();
  const money = useMoney();
  const { data: me } = useMe();
  const form = useForm(firstValues(voucher, ledger));
  const { values, errors, set } = form;
  const [rowPending, setRowPending] = useState(false); // something is typed in the row that is not added yet
  const save = useSave({
    success: voucher ? `${voucher.number} saved` : 'Voucher saved',
    refresh: VOUCHER_REFRESH,
    form,
    onDone: (answer) => navigate(`/journal-vouchers/${answer._id}`, { viewTransition: true, replace: Boolean(voucher) }),
  });

  const branch = me.branches.find((item) => item._id === (voucher?.branch ?? me.branch));
  const types = ledger.voucherTypes.filter((type) => JOURNAL_KINDS.includes(type.kind));
  const type = voucher?.type ?? types.find((item) => item._id === values.type);
  const isSettlement = type?.standard === 'BT';
  const isPosted = voucher?.state === 'posted';
  const rates = useRates(values.date);

  function submit(post) {
    const problems = missing(values, { type: 'Voucher type', date: 'Date' });
    const typedRates = readRates(values, rates, ledger.currency, problems);
    if (rowPending) problems.lines = 'The row above is not in the voucher yet. Add it, or clear it.';
    else if (!values.lines.length) problems.lines = 'Add at least one row.';
    else if (post && totalOf(values.lines, 'debit') !== totalOf(values.lines, 'credit')) problems.lines = `Debits and credits must be equal before posting. They differ by ${money(Math.abs(totalOf(values.lines, 'debit') - totalOf(values.lines, 'credit')))}.`;
    if (values.closing && !values.remarks.trim()) problems.remarks = 'Write who approved this closing voucher.';
    if (isPosted && !values.reason.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    if (Object.keys(problems).length) return form.fail(problems);
    return save.mutate({
      path: voucher ? `/vouchers/${voucher._id}` : '/vouchers',
      method: voucher ? 'PUT' : 'POST',
      body: { ...values, post, ...typedRates, adjustmentDate: values.adjustmentDate || values.date, version: voucher?.__v },
    });
  }

  const [, lineError] = Object.entries(errors).find(([name]) => name === 'lines' || name.startsWith('lines.')) ?? [];
  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); submit(can('voucher-posting:update')); }}>
      <Section title="Voucher" description={`Saved in ${branch.name}.${isPosted ? ' This voucher is posted. Saving cancels its old ledger entry and posts the corrected one.' : ''}`}>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <TextField form={form} name="date" label="Date" type="date" required />
          <SelectField form={form} name="type" label="Voucher type" required disabled={Boolean(voucher)} options={(voucher ? [voucher.type] : types).map((item) => ({ value: item._id, label: `${item.prefix}, ${item.title}` }))} hint={voucher ? `Number ${voucher.number}` : 'The number is given when you save.'} />
          <TextField form={form} name="adjustmentDate" label="Adjustment date" type="date" hint="The date in the ledger. Leave empty to use the date." />
          <TextField form={form} name="reference" label="Reference" />
          <TextField form={form} name="ticketNumber" label="Ticket no." />
          <TextField form={form} name="chequeNumber" label="Cheque number" />
          <SelectField form={form} name="chequeStatus" label="Cheque status" options={CHEQUE_STATUSES} emptyLabel="None" />
          <TextField form={form} name="remarks" label="Remarks" required={values.closing} multiline className="sm:col-span-2 xl:col-span-4" hint={values.closing ? 'Write who approved it.' : undefined} />
          {can('closing-vouchers:create') && type?.standard === 'JV' && <CheckField label="Closing voucher: moves Opening balance equity to Profit brought forward" checked={values.closing} disabled={isPosted} onChange={(on) => set('closing', on)} error={errors.closing} className="sm:col-span-2 xl:col-span-4" />}
        </div>
      </Section>

      <ExchangeRates form={form} rates={rates} branch={branch} company={ledger.currency} what="voucher" />

      <Section title="Detail" description={isSettlement ? 'Enter rows in two branches. The system adds the settlement line of each branch when it is posted.' : 'Cash and bank accounts are not listed here, because only a receipt can move money.'}>
        <Rows {...{ lines: values.lines, onChange: (lines) => set('lines', lines), onPending: setRowPending, ledger, branch, isSettlement, closing: values.closing, rates: rates?.rates ?? {} }} />
        {lineError && <p role="alert" className="mt-3 text-sm text-destructive">{lineError}</p>}
      </Section>

      {voucher && <ReasonField form={form} required={isPosted} />}
      <div className="mt-8 flex flex-wrap justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild><Link to={voucher ? `/journal-vouchers/${voucher._id}` : '/journal-vouchers'} viewTransition>Cancel</Link></Button>
        <div className="flex flex-wrap gap-2">
          {!isPosted && <Button type="button" variant={can('voucher-posting:update') ? 'secondary' : 'default'} disabled={save.isPending} onClick={() => submit(false)}>Save draft</Button>}
          {can('voucher-posting:update') && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : isPosted ? 'Save correction' : 'Save and post'}</Button>}
        </div>
      </div>
    </form>
  );
}

// The fields of one row, and the table of the rows added so far.
function Rows({ lines, onChange, onPending, ledger, branch, isSettlement, closing, rates }) {
  const { data: me } = useMe();
  const empty = { branch: branch._id, account: '', invoiceNumber: '', description: '', debit: '', credit: '', rate: '' };
  const [editing, setEditing] = useState(-1); // the row being changed, or -1 for a new one
  const row = useForm(empty);
  const { values } = row;
  const accountOf = (id) => ledger.accounts.find((account) => account._id === id);
  const account = accountOf(values.account);
  const isForeign = Boolean(account) && account.currency !== ledger.currency;
  const precision = isForeign ? ledger.currencies.find((item) => item.code === account.currency)?.precision ?? 2 : 2;
  const rate = values.rate || rateText(rates[account?.currency]);

  const { branchSettlement, openingEquity, profitBroughtForward } = ledger.setup;
  const choices = ledger.accounts.filter((item) => !item.isControl && item.active && item.branches.includes(values.branch)
    && ![...ledger.moneyControls, branchSettlement].some((control) => item.path.includes(control))
    && (closing ? [openingEquity, profitBroughtForward].includes(item._id) : item._id !== openingEquity));

  const form = {
    ...row,
    set(name, value) {
      row.set(name, value);
      // One row holds one amount: typing on one side clears the other.
      if (value && name === 'debit') row.set('credit', '');
      if (value && name === 'credit') row.set('debit', '');
      if (name === 'branch') row.set('account', '');
      onPending(true);
    },
  };
  function start(index, next) {
    setEditing(index);
    row.setValues(next);
    row.fail({});
    onPending(index >= 0);
  }

  function add() {
    const problems = missing(values, { account: 'Account' });
    const [debit, credit] = ['debit', 'credit'].map((side) => {
      const amount = values[side].trim() ? parseAmount(values[side], precision) : 0;
      if (amount === null) problems[side] = precision ? `Enter an amount, like ${formatAmount(150050, 0, 2)}.` : 'Enter a whole number.';
      return amount;
    });
    if (!problems.debit && !problems.credit && !debit && !credit) problems.debit = 'Enter an amount in debit or credit.';
    const usedRate = isForeign ? parseRate(rate) : null;
    if (isForeign && !usedRate) problems.rate = `Enter what 1 ${account.currency} is worth in ${ledger.currency}.`;
    if (Object.keys(problems).length) return row.fail(problems);

    const inCompany = (amount) => (amount && isForeign ? convert(amount, usedRate, precision) : amount);
    const line = {
      branch: isSettlement ? values.branch : branch._id, account: values.account, invoiceNumber: values.invoiceNumber.trim(), description: values.description.trim(),
      debit: inCompany(debit), credit: inCompany(credit), foreignAmount: isForeign ? debit || credit : null, rate: usedRate,
    };
    onChange(editing >= 0 ? lines.map((item, index) => (index === editing ? line : item)) : [...lines, line]);
    // The next row usually has the same description and the opposite side.
    return start(-1, { ...empty, branch: line.branch, description: line.description });
  }

  function edit(index) {
    const line = lines[index];
    const used = accountOf(line.account);
    const digits = ledger.currencies.find((item) => item.code === used?.currency)?.precision ?? 2;
    const text = (amount) => (!amount ? '' : line.foreignAmount ? formatAmount(line.foreignAmount, 0, digits) : formatAmount(amount));
    start(index, { ...empty, ...line, debit: text(line.debit), credit: text(line.credit), rate: rateText(line.rate) });
  }

  // Enter adds the row instead of saving the voucher.
  function onKeyDown(event) {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.target.role === 'combobox') return;
    event.preventDefault();
    add();
  }

  const unit = isForeign ? ` in ${account.currency}` : '';
  return (
    <>
      <div onKeyDown={onKeyDown} className="mb-6 grid items-start gap-5 rounded-md bg-muted p-4 sm:grid-cols-2 xl:grid-cols-4">
        {isSettlement && <SelectField form={form} name="branch" label="Branch" required options={me.branches.filter((item) => item.active && item.company._id === branch.company._id).map((item) => ({ value: item._id, label: item.name }))} />}
        <AccountField form={form} name="account" label="Account" required accounts={choices} className={isSettlement ? '' : 'sm:col-span-2'} />
        <TextField form={form} name="invoiceNumber" label="Invoice number" maxLength={50} />
        <TextField form={form} name="description" label="Description" maxLength={300} />
        <TextField form={form} name="debit" label={`Debit${unit}`} inputMode="decimal" />
        <TextField form={form} name="credit" label={`Credit${unit}`} inputMode="decimal" />
        {isForeign && <TextField form={{ ...form, values: { rate } }} name="rate" label="Exchange rate" required inputMode="decimal" hint={`${ledger.currency} for 1 ${account.currency}`} />}
        <div className="flex gap-2 sm:pt-5.5">
          <Button type="button" onClick={add}>{editing >= 0 ? 'Update row' : <><Plus /> Add row</>}</Button>
          <Button type="button" variant="ghost" onClick={() => start(-1, empty)}>Clear</Button>
        </div>
      </div>
      <VoucherLines
        lines={lines}
        ledger={ledger}
        withBranch={isSettlement}
        accountOf={(line) => <AccountName account={accountOf(line.account) ?? { title: 'Deleted account' }} />}
        actions={(line, index) => (
          <div className="-ml-2 flex">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit row ${index + 1}`} onClick={() => edit(index)}><Pencil className="text-primary" /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Delete row ${index + 1}`} onClick={() => { onChange(lines.filter((item, place) => place !== index)); start(-1, empty); }}><Trash2 className="text-destructive" /></Button>
          </div>
        )}
      />
    </>
  );
}

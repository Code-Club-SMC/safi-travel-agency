import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { AccountField, SearchField } from '@/components/AccountField';
import { ExchangeRates, readRates, useRates } from '@/components/ExchangeRates';
import { ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger, VOUCHER_REFRESH } from '@/hooks/useLedger';
import { asOptions } from '@/hooks/useLists';
import { useCan, useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { today } from '@/lib/format';
import { convert, formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';
import { CHEQUE_STATUSES, PAYMENT_MODES, receiptPage } from '@/lib/receipts';
import { itemKey, ReceiptItems, readItems } from '@/pages/receipts/ReceiptItems';

const asChoices = (values) => values.map((value) => ({ value, label: value }));
export const EMPTY_PART = { mode: 'Cash', account: '', amount: '', chequeNumber: '', chequeStatus: '', reference: '' };

export function ReceiptForm({ page }) {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['receipts', id], queryFn: () => api(`/receipts/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const options = useQuery({ queryKey: ['receipts', 'options'], queryFn: () => api('/receipts/options') });
  const title = id ? `Edit ${saved.data?.number ?? page.what}` : `Add ${page.what}`;
  const failed = [saved, ledger, options].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !ledger.data || !options.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} {...{ page, receipt: saved.data, ledger: ledger.data, options: options.data }} /></Page>;
}

function firstValues(receipt, page, ledger, me) {
  const text = (name, first = '') => receipt?.[name] ?? first;
  const precisionOf = (code) => ledger.currencies.find((item) => item.code === code)?.precision ?? 2;
  const [digits, own] = [precisionOf(receipt?.currency), precisionOf(receipt?.target.currency)];
  return {
    purpose: receipt?.purpose ?? (page.purposes?.[0] ?? ''),
    type: receipt?.type._id ?? '', date: text('date', today()), adjustmentDate: receipt && receipt.adjustmentDate !== receipt.date ? receipt.adjustmentDate : '',
    mode: text('mode', 'Cash'), account: receipt?.account._id ?? '', party: receipt?.party?._id ?? '', target: receipt && !receipt.party ? receipt.target._id : '', targetBranch: receipt?.targetBranch?._id ?? me.branch,
    amount: receipt ? formatAmount(receipt.foreignAmount ?? receipt.amount, 0, digits) : '', rate: rateText(receipt?.rate),
    chequeNumber: text('chequeNumber'), chequeStatus: text('chequeStatus'), printName: text('printName'), reference: text('reference'), remarks: text('remarks'),
    bookingCategory: receipt?.bookingCategory?._id ?? '', costCentre: receipt?.costCentre?._id ?? '', discountAccount: receipt?.discountAccount?._id ?? '',
    branchRate: rateText(receipt?.branchRate), groupRate: rateText(receipt?.groupRate), reason: '', parts: [EMPTY_PART, { ...EMPTY_PART, mode: 'Bank' }],
    // The amounts typed for each document, by its key.
    rows: Object.fromEntries((receipt?.rows ?? []).map((row) => [itemKey(row), {
      amount: row.amount ? formatAmount(row.amount, 0, own) : '', adjustment: row.adjustment ? formatAmount(row.adjustment, 0, own) : '', adjustmentKind: row.adjustmentKind, credit: row.credit ? formatAmount(row.credit, 0, own) : '',
    }])),
    rowsTouched: !receipt,
  };
}

function Form({ page, receipt, ledger, options }) {
  const navigate = useNavigate();
  const can = useCan();
  const { data: me } = useMe();
  const [address] = useSearchParams(); // a notification opens this form with its party
  const base = useForm(() => {
    const first = firstValues(receipt, page, ledger, me);
    const kind = options.purposes.find((item) => item.value === first.purpose)?.party;
    const wanted = !receipt && kind && options.parties[kind].find((item) => item._id === address.get('party'));
    return wanted ? { ...first, party: wanted._id, printName: wanted.name } : first;
  });
  const { values, errors } = base;
  const accountOf = (id) => ledger.accounts.find((account) => account._id === id);
  const bankId = ledger.setup.bank;
  const isBank = (account) => account.path.includes(bankId);

  const branch = me.branches.find((item) => item._id === (receipt?.branch._id ?? me.branch));
  const purpose = options.purposes.find((item) => item.value === values.purpose);
  const isTransfer = values.purpose === 'transfer';
  const isMulti = values.mode === 'Multi';
  const parties = purpose?.party ? options.parties[purpose.party] : [];
  const party = parties.find((item) => item._id === values.party);
  const target = accountOf(party?.account ?? values.target);
  const account = accountOf(values.account);
  const isPosted = receipt?.state === 'posted';

  const typesFor = (item, bank) => ledger.voucherTypes.filter(({ standard, kind, bank: isBankType }) => {
    if (item.value === 'transfer') return standard === 'FT';
    if (standard === 'EXP') return item.value === 'expense';
    return standard !== 'FT' && kind === (item.out ? 'Payment' : 'Receipt') && (bank === undefined || isBankType === bank);
  });
  const bankOf = (mode) => (mode === 'Multi' || !mode ? undefined : mode !== 'Cash');
  const types = purpose ? typesFor(purpose, bankOf(values.mode)) : [];
  // The type follows the purpose and the payment mode until another fitting one is chosen.
  const typeId = receipt?.type._id ?? (types.some((item) => item._id === values.type) ? values.type : (types.find((item) => ['CRV', 'CPV', 'BR', 'BP', 'EXP', 'FT'].includes(item.standard)) ?? types[0])?._id ?? '');

  const form = {
    ...base,
    set(name, value) {
      base.set(name, value);
      if (name === 'purpose') base.setValues((now) => ({ ...now, party: '', target: '', rows: {}, printName: '' }));
      if (name === 'party') base.setValues((now) => ({ ...now, rows: {}, rowsTouched: true, printName: parties.find((item) => item._id === value)?.name ?? '' }));
      if (name === 'mode' && account && value !== 'Multi' && isBank(account) !== (value !== 'Cash')) base.set('account', '');
      if (name === 'rows') base.set('rowsTouched', true);
    },
  };
  const save = useSave({
    success: receipt ? `${receipt.number} saved` : `${page.what[0].toUpperCase()}${page.what.slice(1)} saved`,
    refresh: VOUCHER_REFRESH,
    form,
    onDone: (answer) => navigate(answer.numbers?.length > 1 ? `/${page.name}` : `/${page.name}/${answer._id}`, { viewTransition: true, replace: Boolean(receipt) }),
  });

  // ---------- Currencies ----------
  const foreign = [...new Set([account, target].filter(Boolean).map((item) => item.currency))].find((code) => code !== ledger.currency);
  const precisionOf = (code) => ledger.currencies.find((item) => item.code === code)?.precision ?? 2;
  const precision = precisionOf(foreign ?? ledger.currency);
  const isSwap = isTransfer && Boolean(foreign) && account?.currency === target?.currency;
  const rates = useRates(values.date);
  const rate = values.rate || rateText(rates?.rates[foreign]);
  const partTotal = values.parts.reduce((sum, part) => sum + (parseAmount(part.amount) ?? 0), 0);
  const amount = isMulti ? partTotal : parseAmount(values.amount || '0', precision);
  const worth = foreign && !isSwap && amount && parseRate(rate) ? convert(amount, parseRate(rate), precision) : foreign ? null : amount;
  const targetIsForeign = Boolean(target) && target.currency !== ledger.currency;

  // ---------- The documents of the party ----------
  const items = useQuery({
    queryKey: ['receipts', 'items', values.party, receipt?._id ?? ''],
    queryFn: () => api(`/receipts/items?${new URLSearchParams({ party: values.party, ...(receipt && { receipt: receipt._id }) })}`),
    enabled: Boolean(values.party), refetchOnWindowFocus: false,
  });
  const itemPrecision = precisionOf(target?.currency ?? ledger.currency);

  function submit(post) {
    const problems = missing({ ...values, type: typeId }, {
      purpose: 'Purpose', date: 'Date', type: 'Voucher type',
      ...(!isMulti && { account: 'Account', amount: 'Amount' }),
      ...(purpose && (purpose.party ? { party: page.partyLabel ?? 'Name', printName: 'Print name' } : { target: isTransfer ? 'To account' : 'Account to debit or credit' })),
      ...(isTransfer && { targetBranch: 'To branch' }),
    });
    if (values.mode === 'Credit') problems.mode = 'Credit means that no money moved. Choose how it was paid, or leave this receipt out.';
    if (!isMulti && !problems.amount && !amount) problems.amount = 'Enter an amount above zero, like 1,500.50.';
    if (isMulti && values.parts.some((part) => !part.account || !parseAmount(part.amount))) problems.parts = 'Every part needs an account and an amount.';
    if (foreign && !isSwap && !parseRate(rate)) problems.rate = `Enter what 1 ${foreign} is worth in ${ledger.currency}.`;
    const typedRates = readRates(values, rates, ledger.currency, problems);
    if (isPosted && !values.reason.trim()) problems.reason = 'Write the reason. It is kept in the history.';
    const read = readItems(values.rows, items.data?.items ?? [], itemPrecision);
    if (values.rowsTouched && read.problem) problems.rows = read.problem;
    const withDiscount = purpose?.party === 'supplier' && read.rows.some((row) => row.adjustment);
    if (withDiscount && !values.discountAccount) problems.discountAccount = 'Choose the account that this discount goes to.';
    if (Object.keys(problems).length) return base.fail(problems);
    const { rowsTouched, ...rest } = values;
    return save.mutate({
      path: receipt ? `/receipts/${receipt._id}` : '/receipts',
      method: receipt ? 'PUT' : 'POST',
      body: {
        ...rest, ...typedRates, post, type: typeId, version: receipt?.__v, amount: amount ?? 0, rate: foreign && !isSwap ? parseRate(rate) : null,
        account: isMulti ? '' : values.account, targetBranch: isTransfer ? values.targetBranch : '', target: purpose.party ? '' : values.target, party: purpose.party ? values.party : '',
        parts: isMulti ? values.parts.map((part) => ({ ...part, amount: parseAmount(part.amount) })) : [], rows: rowsTouched ? read.rows : null,
      },
    });
  }

  const inBranch = (item) => item.branches.includes(branch._id);
  const moneyAccounts = ledger.accounts.filter((item) => !item.isControl && item.active && ledger.moneyControls.some((control) => item.path.includes(control)));
  const accountsOf = (mode) => moneyAccounts.filter((item) => inBranch(item) && (mode === 'Cash') !== isBank(item));
  const targets = purpose && !purpose.party ? ledger.accounts.filter((item) => purpose.accounts.includes(item._id) && item._id !== values.account && (!isTransfer || item.branches.includes(values.targetBranch))) : [];
  const partyLabel = page.partyLabel ?? (purpose?.out ? 'Payment to' : 'Receipt from');
  const settles = Boolean(purpose?.party) && Boolean(values.party);
  const [, rowError] = Object.entries(errors).find(([name]) => name.startsWith('rows')) ?? [];
  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); submit(can('receipt-posting:update')); }}>
      <Section title="Voucher" description={`Saved in ${branch.name}.${isPosted ? ' This receipt is posted. Saving cancels its old ledger entry and posts the corrected one.' : ''}`}>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {!page.purposes && <SelectField form={form} name="purpose" label="Purpose" required disabled={Boolean(receipt)} options={options.purposes.filter((item) => item.page === page.name).map((item) => ({ value: item.value, label: item.title }))} className="sm:col-span-2" />}
          <TextField form={form} name="date" label="Date" type="date" required />
          <TextField form={form} name="adjustmentDate" label="Adjustment date" type="date" hint="The date in the ledger, such as the date on a cheque. Leave empty to use the date." />
          <SelectField form={{ ...form, values: { type: typeId } }} name="type" label="Voucher type" required disabled={Boolean(receipt)} options={(receipt ? [receipt.type] : types).map((item) => ({ value: item._id, label: `${item.prefix}, ${item.title}` }))} hint={receipt ? `Number ${receipt.number}` : 'The number is given when you save.'} />
          <SelectField form={form} name="mode" label="Payment mode" required options={asChoices(receipt ? PAYMENT_MODES : ['Bank', 'Multi', 'POS', 'Credit', 'Credit card', 'Cash'].filter((mode) => mode !== 'Multi' || purpose?.party))} />
          {!isMulti && <AccountField form={form} name="account" label={isTransfer ? 'From account' : 'Account'} required accounts={accountsOf(values.mode)} hint={values.mode === 'Cash' ? 'The cash account that the money moves through.' : 'The bank account that the money moves through.'} />}
          {purpose?.party && <SearchField form={form} name="party" label={partyLabel} required options={asOptions(parties)} />}
          {purpose && !purpose.party && !isTransfer && <AccountField form={form} name="target" label={purpose.out ? 'Paid for' : 'Received for'} required accounts={targets} hint="The account on the other side of the money." />}
          {isTransfer && <SelectField form={form} name="targetBranch" label="To branch" required options={options.branches.map((item) => ({ value: item._id, label: item.name }))} />}
          {isTransfer && <AccountField form={form} name="target" label="To account" required accounts={targets} />}
          {!isMulti && <TextField form={form} name="amount" label={`Amount in ${foreign ?? ledger.currency}`} required inputMode="decimal" />}
          {foreign && !isSwap && <TextField form={{ ...form, values: { rate } }} name="rate" label="Exchange rate" required inputMode="decimal" hint={`${ledger.currency} for 1 ${foreign}.${worth ? ` Worth ${formatAmount(worth)}.` : ''}`} />}
          {!isMulti && values.mode !== 'Cash' && <TextField form={form} name="chequeNumber" label="Cheque number" maxLength={50} hint={purpose?.out ? 'From the current cheque book of this account.' : undefined} />}
          {!isMulti && values.mode !== 'Cash' && <SelectField form={form} name="chequeStatus" label="Cheque status" options={asChoices(CHEQUE_STATUSES)} emptyLabel="Set by the system" disabled={Boolean(receipt?.statusByHand && receipt.clearedOn)} />}
          {purpose?.party && <TextField form={form} name="printName" label="Print name" required maxLength={100} />}
          {!isMulti && <TextField form={form} name="reference" label="Reference no." maxLength={100} />}
          {values.purpose === 'customer-receipt' && <SearchField form={form} name="bookingCategory" label="Booking category" options={asOptions(options.bookingCategories)} emptyLabel="None" />}
          {purpose && !isTransfer && !purpose.party && <SearchField form={form} name="costCentre" label="Cost centre" options={options.costCentres} emptyLabel="None" />}
          <TextField form={form} name="remarks" label="Remarks" multiline maxLength={500} className="sm:col-span-2 xl:col-span-4" />
        </div>
        {isMulti && <Parts form={form} accountsOf={accountsOf} />}
      </Section>

      <ExchangeRates form={form} rates={rates} branch={branch} company={ledger.currency} what="receipt" />

      {settles && (
        <ReceiptItems {...{ form, page, purpose, items, precision: itemPrecision, currency: target?.currency, companyCurrency: ledger.currency, company: worth, received: (targetIsForeign ? amount : worth) ?? 0, rowError, documentsLabel: purpose.party === 'customer' || purpose.party === 'supplier' }}>
          {purpose.party === 'supplier' && purpose.credits && Object.values(values.rows).some((row) => row.adjustment) && (
            <AccountField form={form} name="discountAccount" label="Discount goes to" required accounts={ledger.accounts.filter((item) => options.discountAccounts.includes(item._id))} hint="The cost that it lowers, or an income account." className="mt-5 max-w-md" />
          )}
        </ReceiptItems>
      )}

      {receipt && <ReasonField form={form} required={isPosted} />}
      {!receipt && errors.reason && <ReasonField form={form} required />}
      <div className="mt-8 flex flex-wrap justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild><Link to={receipt ? `/${receiptPage(receipt.purpose).name}/${receipt._id}` : `/${page.name}`} viewTransition>Cancel</Link></Button>
        <div className="flex flex-wrap gap-2">
          {!isPosted && <Button type="button" variant={can('receipt-posting:update') ? 'secondary' : 'default'} disabled={save.isPending} onClick={() => submit(false)}>Save draft</Button>}
          {can('receipt-posting:update') && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : isPosted ? 'Save correction' : 'Save and post'}</Button>}
        </div>
      </div>
    </form>
  );
}

// One payment made in several ways at once. Each part becomes a receipt of its own.
export function Parts({ form, accountsOf }) {
  const { parts } = form.values;
  const [keys, setKeys] = useState(() => parts.map((_, index) => index)); // so that removing a part does not mix up the others
  const change = (index, name, value) => form.set('parts', parts.map((part, place) => (place === index ? { ...part, [name]: value, ...(name === 'mode' && { account: '', chequeNumber: '' }) } : part)));
  const total = parts.reduce((sum, part) => sum + (parseAmount(part.amount) ?? 0), 0);
  return (
    <fieldset className="mt-6">
      <legend className="mb-1 font-semibold text-navy">Parts of this payment</legend>
      <p className="mb-3 text-sm text-muted-foreground">Each part is saved as a receipt with its own number, and pays the invoices below in order.</p>
      {parts.map((part, index) => {
        const own = { values: part, errors: {}, set: (name, value) => change(index, name, value) };
        return (
          <div key={keys[index]} className="appear mb-3 grid items-start gap-5 rounded-md bg-muted p-4 sm:grid-cols-2 xl:grid-cols-6">
            <SelectField form={own} name="mode" label="Payment mode" required options={asChoices(PAYMENT_MODES)} />
            <AccountField form={own} name="account" label="Account" required accounts={accountsOf(part.mode)} className="xl:col-span-2" />
            <TextField form={own} name="amount" label="Amount" required inputMode="decimal" />
            <TextField form={own} name="chequeNumber" label="Cheque no." maxLength={50} disabled={part.mode === 'Cash'} />
            <div className="flex items-start gap-2">
              <TextField form={own} name="reference" label="Ref. no." maxLength={100} className="flex-1" />
              <Button type="button" variant="ghost" size="icon-sm" className="mt-6" aria-label={`Remove part ${index + 1}`} disabled={parts.length <= 2} onClick={() => { form.set('parts', parts.filter((_, place) => place !== index)); setKeys(keys.filter((_, place) => place !== index)); }}><Trash2 className="text-destructive" /></Button>
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" disabled={parts.length >= 10} onClick={() => { form.set('parts', [...parts, EMPTY_PART]); setKeys([...keys, Math.max(...keys) + 1]); }}><Plus /> Add part</Button>
        <p className="font-semibold text-navy">Total {formatAmount(total)}</p>
      </div>
      {form.errors.parts && <p role="alert" className="mt-3 text-sm text-destructive">{form.errors.parts}</p>}
    </fieldset>
  );
}

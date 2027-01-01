import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { AccountField, SearchField } from '@/components/AccountField';
import { AddressFields } from '@/components/AddressFields';
import { AssignBranches } from '@/components/AssignBranches';
import { Contacts } from '@/components/Contacts';
import { CheckField, Field, ReasonField, SelectField, TextField } from '@/components/Fields';
import { History } from '@/components/History';
import { OpeningAmounts } from '@/components/OpeningAmounts';
import { LoadError, Loading, Page } from '@/components/Page';
import { Segments } from '@/components/Segments';
import { ServiceCharges } from '@/components/ServiceCharges';
import { StepForm } from '@/components/StepForm';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { missing, useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { asOptions, useCharges, useLists } from '@/hooks/useLists';
import { useCan, useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { ADDRESS_FIELDS } from '@/lib/address';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { formatAmount, parseAmount } from '@/lib/money';
import { checkOpenings, openingName, openingRows, openingTexts } from '@/lib/openings';
import { isOwedToUs, OWED_SIDES, showForeign, standing, typeOf } from '@/lib/parties';
import { LockButton, OpeningList } from '@/pages/parties/OpeningList';
import { PartyDocuments, PartyStanding } from '@/pages/parties/PartyStanding';

const TEXTS = {
  customer: ['code', 'name', 'shortName', 'details', 'ntn', 'salesTaxNumber', ...ADDRESS_FIELDS],
  supplier: ['code', 'name', 'shortName', 'details', ...ADDRESS_FIELDS],
  officer: ['code', 'firstName', 'lastName', ...ADDRESS_FIELDS],
  staff: ['code', 'name', 'details'],
};
const LINKS = { customer: ['customerType', 'creditTerm', 'officer', 'supplier'] };
const REQUIRED = { customer: { code: 'Code', name: 'Title' }, supplier: { code: 'Code', name: 'Title' }, officer: { code: 'Code', firstName: 'First name', lastName: 'Last name' }, staff: { code: 'Code', name: 'Name' } };
// Customers and suppliers have invoices, so their opening balance can be a list.
const hasInvoices = (kind) => ['customer', 'supplier'].includes(kind);

const commissionIsWrong = (text) => Boolean(text.trim()) && !(parseAmount(text) >= 0 && parseAmount(text) <= 10_000);

// The form of a customer, supplier, sales officer or staff member. `kind` is an item of PARTIES.
export function PartyForm({ kind }) {
  const { id } = useParams();
  const saved = useQuery({ queryKey: [kind.name, id], queryFn: () => api(`/${kind.name}/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const options = useQuery({ queryKey: [kind.name, 'options'], queryFn: () => api(`/${kind.name}/options`) });
  const lists = useLists();
  const charges = useCharges(kind.kind !== 'staff');
  const title = `${id ? 'Edit' : 'Add'} ${kind.what}`;
  const queries = [saved, options, lists, charges];
  const failed = queries.find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if (queries.some((query) => query.isLoading)) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} kind={kind} party={saved.data} options={options.data} lists={lists.data} charges={charges.data} /></Page>;
}

function Form({ kind: { kind, name, what }, party, options, lists, charges }) {
  const navigate = useNavigate();
  const money = useMoney();
  const can = useCan();
  const { data: me } = useMe();
  const isEdit = Boolean(party);
  const company = me.branches.find((branch) => branch._id === me.branch).company;
  const currencyCalled = (code) => ({ code, precision: options.currencies.find((item) => item.code === code)?.precision ?? 2, isForeign: code !== company.currency });

  const savedItems = party?.openings ?? [];
  const savedAmounts = hasInvoices(kind)
    ? savedItems.filter((item) => item.form === 'amount').map((item) => ({ ...item, side: isOwedToUs(kind, item.type) ? 'debit' : 'credit' }))
    : party?.account.openings ?? [];
  const savedList = savedItems.filter((item) => item.form !== 'amount');
  const first = isEdit ? {} : lists.defaults; // what a new one starts with
  const form = useForm({
    ...Object.fromEntries([...TEXTS[kind], ...LINKS[kind] ?? []].map((key) => [key, party?.[key] ?? (['customerType', 'officer', 'country'].includes(key) ? first[key] : '') ?? ''])),
    commission: (party?.commission ?? null) === null ? '' : formatAmount(party.commission),
    creditLimit: (party?.creditLimit ?? null) === null ? '' : formatAmount(party.creditLimit),
    contacts: party?.contacts ?? [], charges: party?.charges ?? [], dynamicFields: party?.dynamicFields ?? [],
    currency: party?.account.currency ?? company.currency, autoLedger: !isEdit, account: party?.account._id ?? '', branches: party?.account.branches ?? [me.branch],
    way: savedList.length ? 'list' : 'amount', items: savedList, ...openingTexts(savedAmounts, currencyCalled(party?.account.currency)),
    ...Object.fromEntries(savedAmounts.map((item) => [openingName(item.branch, 'locked'), item.locked ?? false])),
    reason: '',
  });
  const { values, errors, set } = form;
  const currency = currencyCalled(values.currency);
  const branches = me.branches.filter((branch) => branch.active && values.branches.includes(branch._id));
  const maySeeOpenings = !hasInvoices(kind) || can(`${kind}-openings:view`);
  const errorOf = (part) => Object.entries(errors).find(([key]) => key.startsWith(part))?.[1];
  const save = useSave({
    success: `${what[0].toUpperCase()}${what.slice(1)} ${isEdit ? 'saved' : 'added'}`,
    refresh: [name, 'subsidiary-accounts', 'ledger-options', 'charge-options', 'party-options', 'report', 'self-check'],
    form,
    onDone: () => navigate(`/${name}`, { viewTransition: true }),
  });

  // ---------- The opening balance ----------
  const rows = openingRows(values, currency);
  const amountItems = () => rows.map(({ side, ...row }) => {
    const before = savedAmounts.find((item) => item.branch === row.branch);
    return { invoiceDate: '', invoiceNumber: '', description: '', ...before, _id: before?._id ?? '', form: 'amount', type: typeOf(kind, side === 'debit'), locked: values[openingName(row.branch, 'locked')] ?? false, ...row };
  });
  function openingBody() {
    if (!hasInvoices(kind)) return rows;
    if (!maySeeOpenings || !options.openingDate) return null;
    return values.way === 'list' ? values.items : amountItems();
  }
  function checkOpening() {
    if (!options.openingDate || !maySeeOpenings) return {};
    const problems = values.way === 'list' ? {} : checkOpenings(values, currency);
    if (Object.keys(problems).length) return problems;
    if (hasInvoices(kind) && savedItems.length && values.way !== (savedList.length ? 'list' : 'amount') && !(values.way === 'list' ? values.items : rows).length) {
      return { openings: 'Enter the new opening balance, or go back to the other choice to keep the one that is saved.' };
    }
    return {};
  }
  const signedRows = hasInvoices(kind) && values.way === 'list'
    ? values.items.map((item) => (isOwedToUs(kind, item.type) ? 1 : -1) * (item.foreignAmount ?? item.amount))
    : rows.map((row) => (row.side === 'debit' ? 1 : -1) * (row.foreignAmount ?? row.amount));
  const show = currency.isForeign ? showForeign(currency) : money;
  const laterDate = (branch) => {
    const date = savedAmounts.find((item) => item.branch === branch)?.date;
    return date && date !== options.openingDate ? `This balance counts from ${formatDate(date)}. The old one counts until then.` : undefined;
  };

  // ---------- Saving ----------
  async function submit() {
    const { way: _way, items: _items, autoLedger, account, creditLimit, commission, ...rest } = values;
    const body = {
      ...Object.fromEntries(Object.entries(rest).filter(([key]) => !key.startsWith('opening.'))),
      creditLimit: creditLimit?.trim() ? parseAmount(creditLimit) : null,
      ...(kind === 'officer' && { commission: commission.trim() ? parseAmount(commission) : null }),
      autoLedger, account: autoLedger ? '' : account, openings: openingBody(), version: party?.__v,
    };
    try {
      await save.mutateAsync({ path: isEdit ? `/${name}/${party._id}` : `/${name}`, method: isEdit ? 'PUT' : 'POST', body });
      return null;
    } catch (error) {
      return error.fields; // already shown beside the fields or as a toast
    }
  }
  function checkGeneral() {
    const problems = missing(values, { ...REQUIRED[kind], ...(!isEdit && !values.autoLedger && { account: 'Ledger account' }) });
    if (kind === 'customer' && values.creditLimit.trim() && parseAmount(values.creditLimit) === null) problems.creditLimit = 'Enter an amount, like 50,000. Leave it empty for no limit.';
    if (kind === 'officer' && commissionIsWrong(values.commission)) problems.commission = 'Enter a percentage from 0 to 100, like 1.5. Leave it empty for no commission.';
    return problems;
  }

  // An account that already exists brings its currency, its branches and, for officers and staff, its opening balance.
  const chosen = !isEdit && !values.autoLedger ? options.accounts.find((account) => account._id === values.account) : null;
  function chooseAccount(_name, id) {
    const account = options.accounts.find((item) => item._id === id);
    form.setValues({ ...values, account: id, currency: account.currency, branches: account.branches, ...(!hasInvoices(kind) && openingTexts(account.openings, currencyCalled(account.currency))) });
    form.fail({});
  }

  const text = (key, label, more) => <TextField form={form} name={key} label={label} {...more} />;
  const pick = (key, label, list, hint) => <SearchField form={form} name={key} label={label} options={asOptions(list)} emptyLabel="None" hint={hint} />;
  const names = {
    customer: <>{text('name', 'Title', { required: true, maxLength: 100 })}{text('shortName', 'Short name', { maxLength: 50 })}{text('details', 'Details', { maxLength: 500 })}</>,
    officer: <>{text('firstName', 'First name', { required: true, maxLength: 50 })}{text('lastName', 'Last name', { required: true, maxLength: 50 })}{text('commission', 'Commission %', { inputMode: 'decimal', hint: `A percentage of the customer's fare, earned when a ticket is posted. Staff can change it on a ticket.` })}</>,
    staff: <>{text('name', 'Name', { required: true, maxLength: 100 })}{text('details', 'Description', { maxLength: 500 })}</>,
  };
  const general = {
    title: 'General information',
    description: `Who the ${what} is, and the ledger account that holds what ${kind === 'supplier' ? 'we owe them' : 'is owed'}.`,
    fields: [...TEXTS[kind].filter((key) => !ADDRESS_FIELDS.includes(key)), ...(LINKS[kind] ?? []), 'creditLimit', 'commission', 'currency', 'autoLedger', 'account'],
    check: checkGeneral,
    content: (
      <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
        {text('code', 'Code', { required: true, maxLength: 20 })}
        {names[kind] ?? names.customer}
        {kind === 'customer' && (
          <>
            {pick('customerType', 'Customer type', options.customerTypes)}
            {text('creditLimit', 'Credit limit', { inputMode: 'decimal', hint: `In ${company.currency}, over all branches. Empty means no limit, and 0 means no credit.` })}
            {pick('creditTerm', 'Credit term', options.creditTerms)}
            {text('ntn', 'NTN number', { maxLength: 50 })}
            {text('salesTaxNumber', 'Sales tax number', { maxLength: 50 })}
            {pick('officer', 'SPO', options.officers, 'The sales officer who looks after this customer.')}
            {pick('supplier', 'Same business as supplier', options.suppliers, 'Shows both balances together. They stay separate in the ledger.')}
          </>
        )}
        <SelectField form={form} name="currency" label="Currency" required disabled={isEdit || Boolean(chosen)} options={options.currencies.map((item) => ({ value: item.code, label: `${item.code}, ${item.name}` }))} hint={isEdit ? 'Fixed after saving.' : undefined} />
        <Field label="Control account" required hint="Set on the Account setup page.">{(attributes) => <Input {...attributes} value={options.control ? `${options.control.code} ${options.control.title}` : ''} disabled />}</Field>
        {isEdit
          ? <Field label="Ledger account" required hint="Fixed after saving.">{(attributes) => <Input {...attributes} value={`${party.account.code} ${party.account.title}`} disabled />}</Field>
          : <CheckField label="Auto ledger: open a new ledger account" checked={values.autoLedger} onChange={(on) => set('autoLedger', on)} error={errors.autoLedger} className="sm:col-span-2" />}
        {!isEdit && !values.autoLedger && <AccountField form={{ ...form, set: chooseAccount }} name="account" label="Ledger account" required accounts={options.accounts} noMatch="No account under this control account is free. Turn on auto ledger to open a new one." hint={chosen ? `This account already holds: ${standing(chosen.balance, money)}. That becomes the balance of this ${what}.` : undefined} />}
        {maySeeOpenings && <Field label="Opening balance" hint="Entered in the opening balance section.">{(attributes) => <Input {...attributes} value={standing(signedRows.reduce((total, amount) => total + amount, 0), show)} disabled />}</Field>}
      </div>
    ),
  };
  const address = {
    title: 'Address',
    description: 'Where they are, and their general numbers.',
    fields: ADDRESS_FIELDS,
    check: () => missing(values, { country: 'Country', city: 'City' }),
    content: <AddressFields form={form} lists={lists} required />,
  };
  const contactPersons = { title: 'Contact person', description: 'The people to call or write to.', fields: ['contacts'], content: <Contacts contacts={values.contacts} onChange={(list) => set('contacts', list)} error={errorOf('contacts')} /> };
  const chargeFields = {
    title: 'Charge fields',
    description: `Only for charges that post to other accounts, or have another formula or value, for this ${what}.`,
    fields: ['charges'],
    content: charges && <ServiceCharges rows={values.charges} onChange={(list) => set('charges', list)} options={charges} own={currency.isForeign ? { side: kind, ...currency } : undefined} error={errorOf('charges')} />,
  };
  const dynamicFields = {
    title: 'Dynamic fields',
    description: 'Extra details to ask for on the bookings of this customer.',
    fields: ['dynamicFields'],
    content: <DynamicFields fields={options.dynamicFields} value={values.dynamicFields} onChange={(list) => set('dynamicFields', list)} error={errorOf('dynamicFields')} />,
  };
  const assign = <AssignBranches value={values.branches} onChange={(list) => set('branches', list)} error={errors.branches} only={company._id} everywhere={kind === 'supplier' && lists.rules.suppliersEverywhere} />;
  const checkBranches = () => (values.branches.length ? {} : { branches: 'Assign at least one branch.' });
  const assignBranches = { title: 'Assign branches', description: `The branches that work with this ${what}. At least one is needed.`, fields: ['branches'], check: checkBranches, content: assign };

  const lockOf = (branch) => {
    const before = savedAmounts.find((item) => item.branch === branch);
    const locked = values[openingName(branch, 'locked')] ?? false;
    return before && can(`${kind}-openings:${locked ? 'unlock' : 'lock'}`) && <div className="xl:pt-5"><LockButton locked={locked} name="the opening balance" onChange={(on) => set(openingName(branch, 'locked'), on)} /></div>;
  };
  const amounts = (
    <OpeningAmounts
      form={{ ...form, errors: { ...errors, openings: errorOf('openings') } }}
      branches={branches}
      currency={currency}
      companyCurrency={company.currency}
      sideLabel="Who owes"
      sides={OWED_SIDES}
      hintOf={laterDate}
      isLocked={(branch) => values[openingName(branch, 'locked')] ?? false}
      lockOf={hasInvoices(kind) ? lockOf : undefined}
    />
  );
  const opening = (
    <div className="flex flex-col gap-6">
      {!options.openingDate && <p className="max-w-prose">Set the go-live date on the <Link to="/account-setup" className="text-primary underline underline-offset-4">Account setup</Link> page before entering opening balances.</p>}
      {options.openingDate && (
        <>
          <p className="max-w-prose text-sm text-muted-foreground">What was owed on {formatDate(options.openingDate)}, the day before go-live. Leave it empty when nothing was owed.</p>
          {hasInvoices(kind) && (
            <Segments label="How to enter it" options={[{ value: 'amount', label: 'One amount' }, { value: 'list', label: 'Invoice by invoice' }]} value={values.way} onChange={(way) => set('way', way)} />
          )}
          {hasInvoices(kind) && savedItems.length > 0 && values.way !== (savedList.length ? 'list' : 'amount') && <p className="max-w-prose">When you save, this replaces the opening balance of {standing(party.openings.reduce((total, item) => total + (isOwedToUs(kind, item.type) ? 1 : -1) * item.amount, 0), money)} that is there now.</p>}
          {hasInvoices(kind) && values.way === 'list'
            ? <OpeningList {...{ kind, currency, branches }} items={values.items} onChange={(items) => { set('items', items); form.fail({}); }} allBranches={options.branches} companyCurrency={company.currency} categories={options.bookingCategories} openingDate={options.openingDate} error={errorOf('openings')} />
            : amounts}
        </>
      )}
    </div>
  );
  const openingFields = ['openings', 'opening'];
  const openingBalance = { title: 'Opening balance', description: 'One amount, or every invoice that was still open.', fields: openingFields, check: checkOpening, content: opening };
  const branchesAndOpening = {
    title: 'Branches and opening balance',
    description: `The branches that work with this ${what}, and what was owed in each before the agency started here.`,
    fields: ['branches', ...openingFields],
    check: () => ({ ...checkBranches(), ...checkOpening() }),
    content: <div className="flex flex-col gap-8">{assign}{opening}</div>,
  };
  const past = isEdit && {
    title: 'Documents and history',
    description: 'What makes up the balance now, and every change with its old and new values.',
    content: (
      <>
        <PartyDocuments documents={party.documents} currency={currency} companyCurrency={company.currency} branches={options.branches} />
        <h3 className="mt-10 mb-2 text-base font-semibold">History</h3>
        <History entries={party.history} />
      </>
    ),
  };
  const steps = {
    customer: [general, address, contactPersons, chargeFields, dynamicFields, assignBranches, maySeeOpenings && openingBalance, past],
    supplier: [general, address, contactPersons, chargeFields, assignBranches, maySeeOpenings && openingBalance, past],
    officer: [general, address, chargeFields, branchesAndOpening, past],
    staff: [general, branchesAndOpening, past],
  }[kind].filter(Boolean);
  return (
    <>
      {isEdit && <PartyStanding kind={kind} party={party} currency={currency} companyCurrency={company.currency} branches={options.branches} />}
      <StepForm steps={steps} form={form} isEdit={isEdit} cancelTo={`/${name}`} saveLabel={`Save ${what}`} onSave={submit} pending={save.isPending} footer={isEdit && <ReasonField form={form} />} />
    </>
  );
}

// Which extra fields the bookings of a customer ask for, and which of them staff must fill in.
function DynamicFields({ fields, value, onChange, error }) {
  if (!fields.length) return <p className="border-y py-8 text-muted-foreground">There are no dynamic fields yet. Add them on the Dynamic fields page first.</p>;
  const find = (id) => value.find((item) => item.field === id);
  const tick = (id, label, checked, change, disabled) => <Checkbox aria-label={label} checked={checked} disabled={disabled} onCheckedChange={(on) => onChange(change(on === true))} className="border-input" />;
  return (
    <div className="max-w-2xl overflow-x-auto">
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b-2 border-navy text-navy">{['Dynamic field', 'Ask for it', 'Is mandatory'].map((label) => <th key={label} scope="col" className="px-3 py-2 font-semibold first:pl-0">{label}</th>)}</tr></thead>
        <tbody>
          {fields.map(({ _id, name }) => (
            <tr key={_id} className="border-b">
              <td className="py-2 pr-3">{name}</td>
              <td className="px-3 py-2">{tick(_id, `Ask for ${name}`, Boolean(find(_id)), (on) => (on ? [...value, { field: _id, mandatory: false }] : value.filter((item) => item.field !== _id)))}</td>
              <td className="px-3 py-2">{tick(_id, `${name} is mandatory`, find(_id)?.mandatory ?? false, (on) => value.map((item) => (item.field === _id ? { ...item, mandatory: on } : item)), !find(_id))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

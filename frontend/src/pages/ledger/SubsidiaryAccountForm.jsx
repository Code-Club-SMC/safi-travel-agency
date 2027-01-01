import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { AccountField } from '@/components/AccountField';
import { AssignBranches } from '@/components/AssignBranches';
import { DataTable } from '@/components/DataTable';
import { CheckField, Field, ReasonField, SelectField, TextField } from '@/components/Fields';
import { History } from '@/components/History';
import { LoadError, Loading, Page } from '@/components/Page';
import { StepForm } from '@/components/StepForm';
import { OpeningAmounts } from '@/components/OpeningAmounts';
import { Input } from '@/components/ui/input';
import { missing, useForm } from '@/hooks/useForm';
import { useLedger } from '@/hooks/useLedger';
import { useLists } from '@/hooks/useLists';
import { useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { formatAmount, parseAmount } from '@/lib/money';
import { checkOpenings, openingRows, openingTexts } from '@/lib/openings';
import { PARTIES } from '@/lib/parties';

const SIDES = [{ value: 'debit', label: 'Debit' }, { value: 'credit', label: 'Credit' }];

export function SubsidiaryAccountForm() {
  const { id } = useParams();
  const saved = useQuery({ queryKey: ['subsidiary-accounts', id], queryFn: () => api(`/subsidiary-accounts/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const ledger = useLedger();
  const lists = useLists();
  const title = id ? 'Edit subsidiary account' : 'Add subsidiary account';
  const failed = [saved, ledger, lists].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !ledger.data || !lists.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} account={saved.data} ledger={ledger.data} rules={lists.data.rules} /></Page>;
}

// Budgets are typed as text, one for each period.
const budgetName = (period) => `budget.${period}`;

function firstValues(account, ledger, me) {
  const { precision = 2 } = ledger.currencies.find((item) => item.code === account?.currency) ?? {};
  return {
    parent: account?.parent ?? '', code: account?.code ?? '', title: account?.title ?? '', currency: account?.currency ?? ledger.currency, active: account?.active ?? true, personal: account?.personal ?? false,
    branches: account?.branches ?? [me.branch],
    hasRange: Boolean(account?.postingFrom || account?.postingTo), postingFrom: account?.postingFrom ?? '', postingTo: account?.postingTo ?? '', reason: '',
    ...openingTexts(account?.openings ?? [], { precision }),
    ...Object.fromEntries((account?.budgets ?? []).map((item) => [budgetName(item.period), formatAmount(item.amount)])),
  };
}

function Form({ account, ledger, rules }) {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const form = useForm(firstValues(account, ledger, me));
  const { values, errors, set } = form;
  const isEdit = Boolean(account);
  const parent = ledger.accounts.find((item) => item._id === values.parent);
  const currency = { code: values.currency, precision: ledger.currencies.find((item) => item.code === values.currency)?.precision ?? 2, isForeign: values.currency !== ledger.currency };
  const branches = me.branches.filter((branch) => branch.active && values.branches.includes(branch._id));
  // The name, the branches and the opening balance of a customer, supplier, officer or staff member change on their own page.
  const party = account?.party;
  const onItsPage = party && <p className="max-w-prose">This account belongs to the {PARTIES[party.kind].what} <Link to={`/${PARTIES[party.kind].name}/${party._id}`} viewTransition className="text-primary underline underline-offset-4">{party.name}</Link>. Its title, branches and opening balance change there.</p>;
  // Advances and other liabilities can belong to people, and charges must not use those.
  const canBePersonal = [ledger.setup.advances, ledger.setup.otherLiabilities].some((id) => id && [parent?._id, ...(parent?.path ?? [])].includes(id));
  const startsAtZero = ['Income', 'Expense'].includes(parent?.type);
  const save = useSave({
    success: isEdit ? 'Account saved' : 'Account added',
    refresh: ['subsidiary-accounts', 'ledger-options', 'charge-options', 'self-check'],
    form,
    onDone: () => navigate('/subsidiary-accounts', { viewTransition: true }),
  });

  // Choosing the parent suggests the next free code under it.
  async function chooseParent(name, value) {
    set(name, value);
    try {
      const { code } = await api(`/subsidiary-accounts/next-code/${value}`);
      set('code', code);
    } catch (error) {
      toast.error(error.message);
    }
  }

  function checkDates() {
    const problems = startsAtZero ? {} : checkOpenings(values, currency);
    if (values.hasRange && values.postingFrom && values.postingTo && values.postingFrom > values.postingTo) problems.postingTo = 'The end date must be the same as or after the start date.';
    return problems;
  }

  const checkBudgets = () => Object.fromEntries(ledger.budgetPeriods.map((period) => budgetName(period._id))
    .filter((name) => values[name]?.trim() && parseAmount(values[name]) === null).map((name) => [name, 'Enter an amount, like 50,000.']));

  function checkAccount() {
    const problems = missing(values, { parent: 'Parent account', code: 'Account code', title: 'Title', currency: 'Currency' });
    if (!problems.code && !/^\d{10}$/.test(values.code.trim())) problems.code = 'Enter 10 digits.';
    return problems;
  }

  async function submit() {
    const body = {
      parent: values.parent, code: values.code, title: values.title, currency: values.currency, active: values.active, personal: canBePersonal && values.personal, branches: values.branches, reason: values.reason,
      postingFrom: values.hasRange ? values.postingFrom : '',
      postingTo: values.hasRange ? values.postingTo : '',
      openings: startsAtZero || party ? [] : openingRows(values, currency),
      budgets: ledger.budgetPeriods.map((period) => ({ period: period._id, amount: parseAmount(values[budgetName(period._id)] ?? '') })).filter((item) => item.amount),
      version: account?.__v,
    };
    try {
      await save.mutateAsync({ path: isEdit ? `/subsidiary-accounts/${account._id}` : '/subsidiary-accounts', method: isEdit ? 'PUT' : 'POST', body });
      return null;
    } catch (error) {
      return error.fields; // already shown beside the fields or as a toast
    }
  }

  const dayBefore = (date) => new Date(Date.parse(date) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // A balance that was changed while its date was closed counts from a later date.
  const laterDate = (branch) => {
    const date = account?.openings.find((item) => item.branch === branch)?.date;
    return date && date !== dayBefore(ledger.goLive) ? `This balance counts from ${formatDate(date)}. The old one counts until then.` : undefined;
  };
  const steps = [
    {
      title: 'Account',
      description: 'What the account is, and where it sits in the chart of accounts.',
      fields: ['parent', 'code', 'title', 'currency', 'active', 'personal'],
      check: checkAccount,
      content: (
        <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
          {party && <div className="sm:col-span-2">{onItsPage}</div>}
          <AccountField form={isEdit ? form : { ...form, set: chooseParent }} name="parent" label="Parent account" required disabled={isEdit} accounts={ledger.accounts.filter((item) => item.isControl && item._id !== ledger.setup.branchSettlement)} hint={isEdit ? 'Fixed after saving.' : undefined} />
          <Field label="Account type" required hint="Set by the parent account.">{(attributes) => <Input {...attributes} value={parent?.type ?? ''} disabled />}</Field>
          <TextField form={form} name="code" label="Account code" required maxLength={10} inputMode="numeric" hint="The next free code is filled in for you." />
          <TextField form={form} name="title" label="Title" required disabled={Boolean(party)} />
          <SelectField form={form} name="currency" label="Currency" required disabled={isEdit} options={ledger.currencies.map((item) => ({ value: item.code, label: `${item.code}, ${item.name}` }))} hint={isEdit ? 'Fixed after saving.' : undefined} />
          <CheckField label="Active" checked={values.active} onChange={(on) => set('active', on)} error={errors.active} className="sm:pt-5" />
          {canBePersonal && !party && <CheckField label="Belongs to a person or business, so charges cannot use it" checked={values.personal} onChange={(on) => set('personal', on)} error={errors.personal} className="sm:col-span-2" />}
        </div>
      ),
    },
    {
      title: 'Branches',
      description: 'The branches that can use this account. At least one is needed.',
      fields: ['branches'],
      check: () => (values.branches.length ? {} : { branches: 'Assign at least one branch.' }),
      content: party ? onItsPage : <AssignBranches value={values.branches} onChange={(list) => set('branches', list)} error={errors.branches} only={me.branches.find((branch) => branch._id === me.branch)?.company._id} everywhere={rules.accountsEverywhere} />,
    },
    {
      title: 'Opening balance and dates',
      description: 'What the account held before the agency started here, in each branch.',
      fields: ['openings', 'opening', 'postingFrom', 'postingTo', 'reason'],
      check: checkDates,
      content: (
        <div className="flex flex-col gap-6">
          {startsAtZero && <p>Income and expense accounts start the year at zero, so they have no opening balance.</p>}
          {onItsPage}
          {!party && !startsAtZero && !ledger.goLive && <p>Set the go-live date on the <Link to="/account-setup" className="text-primary underline underline-offset-4">Account setup</Link> page before entering opening balances.</p>}
          {!party && !startsAtZero && ledger.goLive && (
            <>
              <p className="max-w-prose text-sm text-muted-foreground">Opening balances are dated {formatDate(dayBefore(ledger.goLive))}, the day before go-live. Leave the amount empty when there is none.</p>
              <OpeningAmounts form={form} branches={branches} currency={currency} companyCurrency={ledger.currency} sideLabel="Debit or credit" sides={SIDES} hintOf={laterDate} />
            </>
          )}
          <div>
            <CheckField label="Set date range for posting" checked={values.hasRange} onChange={(on) => set('hasRange', on)} />
            {values.hasRange && (
              <div className="appear mt-3 grid max-w-3xl gap-5 sm:grid-cols-2">
                <TextField form={form} name="postingFrom" label="Start date" type="date" />
                <TextField form={form} name="postingTo" label="End date" type="date" />
              </div>
            )}
          </div>
          {isEdit && <ReasonField form={form} />}
        </div>
      ),
    },
    {
      title: 'Budget',
      description: 'A warning shows when a voucher takes the account past its budget. It never stops the posting.',
      fields: ['budget', 'budgets'],
      check: checkBudgets,
      content: (
        <DataTable
          caption="Budgets"
          rows={ledger.budgetPeriods}
          empty="There are no budget periods yet. Add one on the Budget periods page to set a budget."
          columns={[
            { label: 'Period title', value: (period) => period.name },
            { label: 'Dates', value: (period) => `${formatDate(period.startDate)} to ${formatDate(period.endDate)}` },
            {
              label: 'Budget amount',
              className: 'min-w-40',
              value: ({ _id, name }) => (
                <>
                  <Input aria-label={`Budget for ${name}`} aria-invalid={Boolean(errors[budgetName(_id)])} inputMode="decimal" value={values[budgetName(_id)] ?? ''} onChange={(event) => set(budgetName(_id), event.target.value)} />
                  {errors[budgetName(_id)] && <p className="mt-1 text-sm text-destructive">{errors[budgetName(_id)]}</p>}
                </>
              ),
            },
          ]}
        />
      ),
    },
    ...(isEdit ? [{ title: 'History', description: 'Every change to this account, with the old and new values.', content: <History entries={account.history} /> }] : []),
  ];
  return <StepForm steps={steps} form={form} isEdit={isEdit} cancelTo="/subsidiary-accounts" saveLabel="Save account" onSave={submit} pending={save.isPending} />;
}

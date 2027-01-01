import { CheckField, Field, SelectField } from '@/components/Fields';
import { Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useForm } from '@/hooks/useForm';
import { useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

export function Profile() {
  const { data: me } = useMe();
  const form = useForm({
    company: me.branches.find((branch) => branch._id === me.branch)?.company._id ?? '',
    branch: me.branch ?? '',
    reportingBranches: me.reportingBranches,
  });
  const save = useSave({ success: 'Profile saved', refresh: ['me'], form });
  const { company, reportingBranches } = form.values;

  const active = me.branches.filter((branch) => branch.active); // the others only show in reports
  const companies = [...new Map(active.map((branch) => [branch.company._id, branch.company.name]))].map(([value, label]) => ({ value, label }));
  const branches = active.filter((branch) => branch.company._id === company).map((branch) => ({ value: branch._id, label: branch.name }));
  const allTicked = reportingBranches.length === me.branches.length;

  if (!me.branches.length) return <Page title="Profile"><p>No branch is assigned to you yet. Ask your administrator to assign one.</p></Page>;

  // The form's company only filters the branch list.
  const companyForm = { ...form, set: (name, value) => { form.set(name, value); form.set('branch', ''); } };

  function submit(event) {
    event.preventDefault();
    if (!form.values.branch) return form.fail({ branch: 'Branch name is required.' });
    if (!reportingBranches.length) return form.fail({ reportingBranches: 'Tick at least one branch for reports.' });
    return save.mutate({ path: '/auth/profile', method: 'PUT', body: { branch: form.values.branch, reportingBranches } });
  }

  const tick = (id, on) => form.set('reportingBranches', on ? [...reportingBranches, id] : reportingBranches.filter((item) => item !== id));
  return (
    <Page title="Profile">
      <form noValidate onSubmit={submit} className="flex max-w-3xl flex-col gap-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Name" required>{(attributes) => <Input {...attributes} value={me.displayName} disabled />}</Field>
          <Field label="Group of company" required>{(attributes) => <Input {...attributes} value={me.companyGroup} disabled />}</Field>
          <SelectField form={companyForm} name="company" label="Company" required options={companies} />
          <SelectField form={form} name="branch" label="Branch name" required options={branches} hint="New records are saved in this branch." />
        </div>
        <fieldset>
          <legend className="font-semibold text-navy">Reporting branches</legend>
          <p className="mb-2 text-sm text-muted-foreground">Reports cover the branches you tick.</p>
          <CheckField label="All branches" checked={allTicked} onChange={(on) => form.set('reportingBranches', on ? me.branches.map((branch) => branch._id) : [])} />
          <div className="grid gap-x-6 border-t sm:grid-cols-2">
            {me.branches.map((branch) => <CheckField key={branch._id} label={`${branch.name} (${branch.company.name}${branch.active ? '' : ', switched off'})`} checked={reportingBranches.includes(branch._id)} onChange={(on) => tick(branch._id, on)} />)}
          </div>
          {form.errors.reportingBranches && <p role="alert" className="text-sm text-destructive">{form.errors.reportingBranches}</p>}
        </fieldset>
        <Button type="submit" className="self-start" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Button>
      </form>
    </Page>
  );
}

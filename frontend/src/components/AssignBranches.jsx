import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { CheckField, SelectField } from '@/components/Fields';
import { LoadError, Loading } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';

// Two tables: the branches that can still be assigned, and those that are. `only` limits them to one company,
// and `everywhere` adds a tick for all of them at once.
export function AssignBranches({ value, onChange, error, only, everywhere }) {
  const { data: me } = useMe();
  const [company, setCompany] = useState(only ?? '');
  const { data, error: loadError, refetch } = useQuery({ queryKey: ['companies'], queryFn: () => api('/companies') });
  if (loadError) return <LoadError error={loadError} retry={refetch} />;
  if (!data) return <Loading />;

  const companyName = (branch) => data.companies.find((item) => item._id === branch.company)?.name;
  // Nobody can assign a branch that they cannot work in themselves.
  const mine = new Set(me.branches.filter((branch) => branch.active).map((branch) => branch._id));
  const available = data.branches.filter((branch) => mine.has(branch._id) && !value.includes(branch._id) && (!company || branch.company === company));
  const assigned = data.branches.filter((branch) => value.includes(branch._id));
  const columns = [{ label: 'Company name', value: companyName }, { label: 'Branch name', value: (branch) => branch.name }, { label: 'Currency', value: (branch) => branch.currency }];
  const add = { label: 'Assign', className: 'py-1', value: (branch) => <Button type="button" variant="ghost" size="icon-sm" aria-label={`Assign ${branch.name}`} onClick={() => onChange([...value, branch._id])}><Plus className="text-primary" /></Button> };
  const remove = { label: 'Remove', className: 'py-1', value: (branch) => <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${branch.name}`} onClick={() => onChange(value.filter((id) => id !== branch._id))}><X className="text-destructive" /></Button> };

  return (
    <>
      {!only && <SelectField form={{ values: { company }, errors: {}, set: (name, choice) => setCompany(choice) }} name="company" label="Company" emptyLabel="All companies" options={data.companies.map((item) => ({ value: item._id, label: item.name }))} className="mb-6 max-w-sm" />}
      {everywhere && <CheckField label="Visible to all branches" checked={!available.length} onChange={(on) => onChange(on ? [...value, ...available.map((branch) => branch._id)] : value.slice(0, 1))} className="mb-4" />}
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-8 xl:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 font-semibold">Available branches</h3>
          <DataTable columns={[...columns, add]} rows={available} caption="Available branches" empty="No other branch is available." />
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 font-semibold">Assigned branches</h3>
          <DataTable columns={[...columns, remove]} rows={assigned} caption="Assigned branches" empty="No branch is assigned yet." />
        </div>
      </div>
    </>
  );
}

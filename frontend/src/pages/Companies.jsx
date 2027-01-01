import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { RecordForm } from '@/components/RecordForm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';

const currency = { name: 'currency', label: 'Currency', required: true, hint: 'Three letters, like PKR', maxLength: 3, first: 'PKR', check: (code) => !/^[a-z]{3}$/i.test(code.trim()) && 'Enter the three-letter currency code, like PKR.' };
const contact = [{ name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address', multiline: true, className: 'sm:col-span-2' }];

const FORMS = {
  group: { title: 'group of companies', path: '/companies/group', fields: [{ name: 'name', label: 'Group of companies', required: true }, currency] },
  company: {
    title: 'company', path: '/companies',
    fields: [{ name: 'name', label: 'Company name', required: true }, currency, { name: 'licenceNumber', label: 'Licence number' }, { name: 'ntn', label: 'NTN' }, ...contact],
  },
  branch: {
    title: 'branch', path: '/companies/branches',
    fields: [{ name: 'company', label: 'Company', required: true, type: 'select', fixed: true }, { name: 'code', label: 'Branch code', required: true, hint: 'A short code, like HO', maxLength: 20 }, { name: 'name', label: 'Branch name', required: true }, currency, { name: 'iataNumber', label: 'IATA number' }, ...contact, { name: 'active', label: 'Active', type: 'tick', first: true }],
  },
};

export function Companies() {
  const can = useCan();
  const [editing, setEditing] = useState(null); // { kind, record }
  const [open, setOpen] = useState(false);
  const { data, error, refetch } = useQuery({ queryKey: ['companies'], queryFn: () => api('/companies') });
  if (error) return <Page title="Companies and branches"><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title="Companies and branches"><Loading /></Page>;

  const edit = (kind, record) => { setEditing({ kind, record, opened: Date.now() }); setOpen(true); };
  function formOf({ kind, record }) {
    const { title, path, fields } = FORMS[kind];
    const companies = { options: data.companies.map((item) => ({ value: item._id, label: item.name })), first: data.companies.length === 1 ? data.companies[0]._id : '' };
    return { title, path: record && kind !== 'group' ? `${path}/${record._id}` : path, fields: fields.map((field) => (field.name === 'company' ? { ...field, ...companies } : field)) };
  }
  const addButton = (kind) => can('companies:create') && <Button size="sm" onClick={() => edit(kind)}><Plus /> Add {kind}</Button>;
  const actions = (kind) => ({ label: 'Actions', className: 'py-1 [&_button]:-ml-2 [&_a]:-ml-2', value: (record) => can('companies:update') && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${record.name}`} onClick={() => edit(kind, record)}><Pencil className="text-primary" /></Button> });

  return (
    <Page title="Companies and branches">
      <Section title="Group of companies" description="Everything the agency owns. Group reports use this name and currency.">
        <DataTable columns={[{ label: 'Name', value: (item) => item.name }, { label: 'Currency', value: (item) => item.currency }, actions('group')]} rows={[data.group]} caption="Group of companies" />
      </Section>
      <Section title="Companies" description="Reports print the licence number and NTN in their heading." actions={addButton('company')}>
        <DataTable
          caption="Companies"
          rows={data.companies}
          empty="There are no companies yet."
          columns={[{ label: 'Company name', value: (item) => item.name }, { label: 'Currency', value: (item) => item.currency }, { label: 'Licence number', value: (item) => item.licenceNumber }, { label: 'NTN', value: (item) => item.ntn }, { label: 'Phone', value: (item) => item.phone }, actions('company')]}
        />
      </Section>
      <Section title="Branches" description="Every record belongs to a branch." actions={addButton('branch')}>
        <DataTable
          caption="Branches"
          rows={data.branches}
          empty="There are no branches yet."
          columns={[{ label: 'Code', value: (item) => item.code }, { label: 'Branch name', value: (item) => item.name }, { label: 'Company name', value: (item) => data.companies.find((company) => company._id === item.company)?.name }, { label: 'Currency', value: (item) => item.currency }, { label: 'IATA number', value: (item) => item.iataNumber }, { label: 'Phone', value: (item) => item.phone }, { label: 'Status', value: (item) => (item.active ? 'Active' : 'Not active') }, actions('branch')]}
        />
      </Section>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {editing && <RecordForm key={editing.opened} {...formOf(editing)} record={editing.record} refresh={['companies', 'branch-images', 'me', 'ledger-options']} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

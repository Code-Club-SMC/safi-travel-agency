import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { LoadError, Loading } from '@/components/Page';
import { SearchBox } from '@/components/SearchList';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';

export function AssignGroups({ value, onChange, error }) {
  const [search, setSearch] = useState('');
  // shortcut: shows the first 100 groups, add page buttons when an agency has more
  const { data, error: loadError, refetch } = useQuery({ queryKey: ['groups', 'all'], queryFn: () => api('/groups?size=100') });
  if (loadError) return <LoadError error={loadError} retry={refetch} />;
  if (!data) return <Loading />;

  const words = search.trim().toLowerCase();
  const rows = data.rows.filter((group) => `${group.name} ${group.description}`.toLowerCase().includes(words));
  const columns = [
    { label: 'Group name', value: (group) => group.name },
    { label: 'Description', value: (group) => group.description },
    {
      label: 'Assign',
      value: (group) => <Checkbox aria-label={`Assign ${group.name}`} checked={value.includes(group._id)} onCheckedChange={(on) => onChange(on ? [...value, group._id] : value.filter((id) => id !== group._id))} className="border-input" />,
    },
  ];
  return (
    <>
      <SearchBox label="Search groups" value={search} onChange={setSearch} />
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <DataTable columns={columns} rows={rows} caption="Groups" empty={words ? `No group matches "${search}".` : 'There are no groups yet. You can give rights on the next step instead.'} />
    </>
  );
}

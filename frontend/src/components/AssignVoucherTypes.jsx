import { useQuery } from '@tanstack/react-query';
import { DataTable } from '@/components/DataTable';
import { LoadError, Loading } from '@/components/Page';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';

// The types of vouchers, or with `kind` 'visit-types' those of sale invoices, that a user may choose.
export function AssignVoucherTypes({ kind = 'voucher-types', value, onChange, error }) {
  const { data, error: loadError, refetch } = useQuery({ queryKey: [kind, 'to-assign'], queryFn: () => api(`/users/${kind}`) });
  const titleOf = (type) => type.title ?? type.name;
  if (loadError) return <LoadError error={loadError} retry={refetch} />;
  if (!data) return <Loading />;
  const columns = [
    { label: 'Title', value: titleOf },
    ...(kind === 'voucher-types' ? [{ label: 'Prefix', value: (type) => type.prefix }] : []),
    { label: 'Company name', value: (type) => type.company?.name },
    {
      label: 'Assign',
      value: (type) => <Checkbox aria-label={`Assign ${titleOf(type)}`} checked={value.includes(type._id)} onCheckedChange={(on) => onChange(on ? [...value, type._id] : value.filter((id) => id !== type._id))} className="border-input" />,
    },
  ];
  return (
    <>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <DataTable columns={columns} rows={data} caption="Types" empty="There are no types yet." />
    </>
  );
}

import { useQuery } from '@tanstack/react-query';
import { ImageUp, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { SelectField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useForm } from '@/hooks/useForm';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';

const PLACES = { logo1: 'Logo 1', logo2: 'Logo 2', signature1: 'Signature 1', signature2: 'Signature 2', signature3: 'Signature 3' };
const MAX_BYTES = 1024 * 1024;

export function BranchImages() {
  const [branchId, setBranchId] = useState('');
  const { data: branches, error, refetch } = useQuery({ queryKey: ['branch-images'], queryFn: () => api('/branch-images'), refetchOnWindowFocus: false });
  const branch = branches?.find((item) => item._id === branchId);
  if (error) return <Page title="Branch images"><LoadError error={error} retry={refetch} /></Page>;
  if (!branches) return <Page title="Branch images"><Loading /></Page>;
  return (
    <Page title="Branch images">
      <SelectField form={{ values: { branch: branchId }, errors: {}, set: (name, value) => setBranchId(value) }} name="branch" label="Branch" required placeholder="Choose a branch" options={branches.map((item) => ({ value: item._id, label: item.name }))} hint="Logos print on reports and invoices, signatures on vouchers." className="mb-8 max-w-sm" />
      {branch && <ImagesForm key={`${branch._id} ${branch.__v}`} branch={branch} />}
    </Page>
  );
}

function ImagesForm({ branch }) {
  const canChange = useCan()('branch-images:update');
  const form = useForm({}); // only the places that were changed: a new image, or null to remove it
  const save = useSave({ success: 'Images saved', refresh: ['branch-images', 'me'], form });
  const changed = Object.keys(form.values).length > 0;

  function submit(event) {
    event.preventDefault();
    save.mutate({ path: `/branch-images/${branch._id}`, method: 'PUT', body: { ...form.values, version: branch.__v } });
  }

  return (
    <form onSubmit={submit} className="appear flex flex-col gap-8">
      <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(PLACES).map(([key, label]) => (
          <ImageField key={key} label={label} saved={branch[key]} value={form.values[key]} error={form.errors[key]} disabled={!canChange} onChange={(value) => form.set(key, value)} onError={(message) => form.fail({ ...form.errors, [key]: message })} />
        ))}
      </div>
      {canChange && <Button type="submit" className="self-start" disabled={!changed || save.isPending}>{save.isPending ? 'Saving…' : 'Save images'}</Button>}
    </form>
  );
}

function ImageField({ label, saved, value, error, disabled, onChange, onError }) {
  const id = useId();
  const source = value === undefined ? saved && `/api/images/${saved}` : value;

  function choose(event) {
    const [file] = event.target.files;
    event.target.value = ''; // so the same file can be chosen again
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) return onError('Choose a PNG or JPG image.');
    if (file.size > MAX_BYTES) return onError('This image is larger than 1 MB. Choose a smaller one.');
    const reader = new FileReader();
    reader.onload = () => onChange(reader.result);
    reader.onerror = () => onError('This file could not be read. Choose another one.');
    return reader.readAsDataURL(file);
  }

  return (
    <div role="group" aria-label={label}>
      <h2 className="mb-2 font-semibold">{label}</h2>
      <div className="grid h-40 place-items-center overflow-hidden rounded-md border bg-muted p-3">
        {source ? <img src={source} alt={`${label} preview`} className="max-h-full max-w-full object-contain" /> : <span className="text-sm text-muted-foreground">No image</span>}
      </div>
      {!disabled && (
        <div className="mt-2 flex items-center gap-2">
          <input id={id} type="file" accept="image/png,image/jpeg" className="peer sr-only" onChange={choose} aria-invalid={Boolean(error)} />
          <Button variant="outline" size="sm" asChild className="peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50"><label htmlFor={id} className="cursor-pointer"><ImageUp /> {source ? 'Replace' : 'Choose image'}<span className="sr-only"> for {label}</span></label></Button>
          {source && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}><Trash2 className="text-destructive" /> Remove<span className="sr-only"> {label}</span></Button>}
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>}
    </div>
  );
}

import { useState } from 'react';
import { SearchBox } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { CheckField, SelectField } from '@/components/Fields';

// Ticks for many customers or suppliers, with a search box. `parties` is a list of { _id, code, name, customerType }.
export function PickParties({ parties, value, onChange, what, types = [], error }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  if (!parties.length) return <p className="border-y py-8 text-muted-foreground">There are no {what} yet. They appear here once they have been added.</p>;
  const words = search.trim().toLowerCase().split(/\s+/);
  const shown = parties.filter((party) => (!type || party.customerType === type) && words.every((word) => `${party.code} ${party.name}`.toLowerCase().includes(word)));
  const ids = shown.map((party) => party._id);
  return (
    <div>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-end gap-x-4">
        <SearchBox label={`Search ${what}`} value={search} onChange={setSearch} />
        {types.length > 0 && <SelectField form={{ values: { type }, errors: {}, set: (_name, choice) => setType(choice) }} name="type" label="Customer type" emptyLabel="All types" options={types.map(({ _id, name }) => ({ value: _id, label: name }))} className="mb-4 w-full max-w-xs" />}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <span role="status">{value.length} of {parties.length} chosen</span>
        <Button type="button" variant="outline" size="sm" disabled={!ids.length} onClick={() => onChange([...new Set([...value, ...ids])])}>Choose all shown</Button>
        <Button type="button" variant="outline" size="sm" disabled={!value.length} onClick={() => onChange([])}>Clear</Button>
      </div>
      <ul className="grid max-h-80 gap-x-6 overflow-y-auto border-y py-2 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((party) => (
          <li key={party._id}><CheckField label={`${party.code} ${party.name}${party.company?.name ? `, ${party.company.name}` : ''}`} checked={value.includes(party._id)} onChange={(on) => onChange(on ? [...value, party._id] : value.filter((id) => id !== party._id))} /></li>
        ))}
        {!shown.length && <li className="py-4 text-sm text-muted-foreground">Nothing matches. Check the spelling or search for less.</li>}
      </ul>
    </div>
  );
}

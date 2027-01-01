import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError, Loading } from '@/components/Page';
import { SearchBox } from '@/components/SearchList';
import { Checkbox } from '@/components/ui/checkbox';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';

const ACTIONS = ['create', 'view', 'update', 'delete', 'lock', 'unlock'];
const titleCase = (word) => word[0].toUpperCase() + word.slice(1);

// Ticks for what may be done on each page. `rights` is a list such as ["users:view", "users:update"].
export function RightsTable({ rights, onChange, disabled, error }) {
  const can = useCan();
  const [search, setSearch] = useState('');
  const { data: resources, error: loadError, refetch } = useQuery({ queryKey: ['resources'], queryFn: () => api('/resources'), staleTime: Infinity });

  if (loadError) return <LoadError error={loadError} retry={refetch} />;
  if (!resources) return <Loading />;

  const held = new Set(rights);
  const words = search.trim().toLowerCase();
  const shown = resources.filter((resource) => `${resource.name} ${resource.category}`.toLowerCase().includes(words));
  // Nobody can hand out a right they do not have.
  const rightsOf = (resource) => resource.actions.map((action) => `${resource.key}:${action}`).filter(can);
  const shownRights = shown.flatMap(rightsOf);

  function tick(list, on) {
    const next = new Set(held);
    for (const right of list) {
      const page = right.split(':')[0];
      if (on) next.add(right).add(`${page}:view`); // changing something includes seeing it
      else if (right === `${page}:view`) [...next].filter((item) => item.startsWith(`${page}:`)).forEach((item) => next.delete(item));
      else next.delete(right);
    }
    onChange([...next]);
  }

  const box = (label, list) => {
    const ticked = list.filter((right) => held.has(right)).length;
    return <Checkbox aria-label={label} disabled={disabled || !list.length} checked={ticked > 0 && ticked === list.length ? true : ticked > 0 ? 'indeterminate' : false} onCheckedChange={() => tick(list, ticked !== list.length)} className="border-input align-middle" />;
  };

  return (
    <>
      <SearchBox label="Search pages" value={search} onChange={setSearch} />
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      {shown.length ? (
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">What may be done on each page</caption>
            <thead className="sticky top-0 bg-background shadow-[0_2px_0_var(--navy)]">
              <tr className="text-navy">
                <th scope="col" className="w-10 py-2 pl-1">{box('Tick all', shownRights)}</th>
                <th scope="col" className="px-3 py-2 font-semibold">Page</th>
                <th scope="col" className="px-3 py-2 font-semibold">Category</th>
                {ACTIONS.map((action) => <th key={action} scope="col" className="px-3 py-2 text-center font-semibold">{titleCase(action)}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((resource) => (
                <tr key={resource.key} className="border-b hover:bg-muted">
                  <td className="py-2 pl-1">{box(`Tick all of ${resource.name}`, rightsOf(resource))}</td>
                  <th scope="row" className="px-3 py-2 font-normal">{resource.name}</th>
                  <td className="px-3 py-2 text-muted-foreground">{resource.category}</td>
                  {ACTIONS.map((action) => {
                    const right = `${resource.key}:${action}`;
                    return (
                      <td key={action} className="px-3 py-2 text-center">
                        {resource.actions.includes(action) && <Checkbox aria-label={`${titleCase(action)} ${resource.name}`} checked={held.has(right)} disabled={disabled || !can(right)} onCheckedChange={(on) => tick([right], on === true)} className="border-input align-middle" />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="border-y py-8 text-muted-foreground">No page matches "{search}".</p>}
    </>
  );
}

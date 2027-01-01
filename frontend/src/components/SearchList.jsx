import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, Pagination } from '@/components/DataTable';
import { LoadError, Loading } from '@/components/Page';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export function SearchBox({ label, value, onChange }) {
  return (
    <div className="relative mb-4 w-full max-w-sm">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
      <Input type="search" aria-label={label} placeholder={label} className="pl-9" value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

// A list page: search box, table and page buttons. `name` is both the address and the cache key.
// `params` are more filters for the server, and `filters` the fields that set them.
// `first` is a search that is there from the start.
export function SearchList({ name, searchLabel, columns, empty, params = {}, filters, first = '' }) {
  const [typed, setTyped] = useState(first);
  const [view, setView] = useState({ search: first, page: 1, size: 10 });
  const { search, page, size } = view;

  // Wait until the user stops typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setView((current) => (current.search === typed ? current : { ...current, search: typed, page: 1 })), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const { data, error, refetch } = useQuery({
    queryKey: [name, 'list', view, params],
    queryFn: () => api(`/${name}?${new URLSearchParams({ ...view, ...params })}`),
    placeholderData: keepPreviousData,
  });

  // The last row of the last page was deleted: show the page before it.
  const last = data ? Math.max(1, Math.ceil(data.total / size)) : page;
  if (page > last) setView({ ...view, page: last });

  if (error) return <LoadError error={error} retry={refetch} />;
  return (
    <>
      <div className="flex flex-wrap gap-x-4">
        <SearchBox label={searchLabel} value={typed} onChange={setTyped} />
        {filters}
      </div>
      {data ? (
        <>
          <DataTable columns={columns} rows={data.rows} firstNumber={(page - 1) * size + 1} caption={searchLabel} empty={search ? `Nothing matches "${search}". Check the spelling or search for less.` : empty} />
          <Pagination page={page} size={size} total={data.total} onChange={(change) => setView({ ...view, ...change })} />
        </>
      ) : <Loading />}
    </>
  );
}

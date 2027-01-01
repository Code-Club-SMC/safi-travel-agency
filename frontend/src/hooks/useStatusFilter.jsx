import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDate } from '@/lib/format';

// The status filter of a list of documents. `choices` is a list of [value, label], and the first one is "all".
// It lives in the address with an optional from and to, so the dashboard can open the documents that it counted.
export function useStatusFilter(choices) {
  const [address, setAddress] = useSearchParams();
  const { state, from, to } = Object.fromEntries(address);
  const chosen = choices.some(([value]) => value === state) ? state : 'all';
  const set = (changes) => setAddress(Object.fromEntries(Object.entries({ state, from, to, ...changes }).filter(([, value]) => value)), { replace: true });
  return {
    chosen,
    isFiltered: chosen !== 'all' || Boolean(from || to),
    params: { ...(chosen !== 'all' && { state: chosen }), ...(from && { from }), ...(to && { to }) },
    filter: (
      <>
        <Select value={chosen} onValueChange={(value) => set({ state: value === 'all' ? '' : value })}>
          <SelectTrigger aria-label="Status" className="mb-4 w-44"><SelectValue /></SelectTrigger>
          <SelectContent position="popper">{choices.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
        {(from || to) && (
          <p className="mb-4 flex flex-wrap items-center gap-x-2 text-sm">
            {from && `From ${formatDate(from)}`} {to && `to ${formatDate(to)}`}
            <Button variant="link" size="sm" className="px-0" onClick={() => set({ from: '', to: '' })}>Show all dates</Button>
          </p>
        )}
      </>
    ),
  };
}

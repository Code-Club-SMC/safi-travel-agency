import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

// `columns` is a list of { label, value(row), className }. A "No." column is added first.
export function DataTable({ columns, rows, firstNumber = 1, empty, caption, rowKey = (row) => row._id }) {
  if (!rows.length) return <p className="border-y py-8 text-muted-foreground">{empty}</p>;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b-2 border-navy text-navy">
            <th scope="col" className="w-12 py-2 pr-3 font-semibold">No.</th>
            {columns.map((column) => <th key={column.label} scope="col" className={cn('px-3 py-2 font-semibold whitespace-nowrap', column.className)}>{column.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row)} className="border-b hover:bg-muted">
              <td className="py-2 pr-3 align-top text-muted-foreground">{firstNumber + index}</td>
              {columns.map((column) => <td key={column.label} className={cn('px-3 py-2 align-top', column.className)}>{column.value(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SIZES = [10, 25, 50, 100];

export function Pagination({ page, size, total, onChange }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (!total) return null;
  const buttons = [
    { label: 'First page', icon: ChevronFirst, page: 1, disabled: page <= 1 },
    { label: 'Previous page', icon: ChevronLeft, page: page - 1, disabled: page <= 1 },
    { label: 'Next page', icon: ChevronRight, page: page + 1, disabled: page >= last },
    { label: 'Last page', icon: ChevronLast, page: last, disabled: page >= last },
  ];
  return (
    <div className="no-print mt-3 flex flex-wrap items-center justify-end gap-x-6 gap-y-2 text-sm">
      <div className="flex items-center gap-2">
        <span id="page-size">Rows per page</span>
        <Select value={String(size)} onValueChange={(value) => onChange({ page: 1, size: Number(value) })}>
          <SelectTrigger size="sm" aria-labelledby="page-size"><SelectValue /></SelectTrigger>
          <SelectContent position="popper">{SIZES.map((value) => <SelectItem key={value} value={String(value)}>{value}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <span role="status">{(page - 1) * size + 1} to {Math.min(page * size, total)} of {total.toLocaleString('en')}</span>
      <div className="flex">
        {buttons.map(({ label, icon: Icon, page: target, disabled }) => (
          <Button key={label} variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={() => onChange({ page: target, size })}><Icon /></Button>
        ))}
      </div>
    </div>
  );
}

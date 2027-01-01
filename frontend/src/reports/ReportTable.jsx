import { cn } from '@/lib/utils';
import { cellText, columnGroups, hasTotals } from '@/reports/cells';

// The table of a report. Rows can be `bold`, indented by `level`, or a `heading` across the whole table. `footer` holds the total rows.
export function ReportTable({ columns, rows, footer = [], numbered, firstNumber = 1, empty, caption, money }) {
  if (!rows.length && !hasTotals(columns, footer)) return <p className="border-y py-8 text-muted-foreground">{empty}</p>;
  const groups = columnGroups(columns);
  const alignment = (column) => cn('px-2 py-2 align-top first:pl-0', column.amount && 'text-right whitespace-nowrap', column.className);

  const cells = (row) => columns.map((column, index) => (
    <td key={`${column.group}${column.label}`} className={alignment(column)} style={row.level && index === 0 ? { paddingLeft: `${row.level * 1.25}rem` } : undefined}>
      {column.view && !row.bold ? column.view(row) : cellText(column, row, money)}
    </td>
  ));
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-navy">
          {groups && (
            <tr>
              {numbered && <td />}
              {groups.map((group, index) => <th key={`${group.label}${index}`} scope="colgroup" colSpan={group.span} className={cn('px-2 pt-2 text-center font-semibold', group.label && 'border-b')}>{group.label}</th>)}
            </tr>
          )}
          <tr className="border-b-2 border-navy">
            {numbered && <th scope="col" className="w-12 py-2 pr-3 font-semibold">No.</th>}
            {columns.map((column) => <th key={`${column.group}${column.label}`} scope="col" className={cn(alignment(column), 'align-bottom font-semibold whitespace-normal')}>{column.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {!rows.length && <tr><td colSpan={columns.length + (numbered ? 1 : 0)} className="py-4 text-muted-foreground">{empty}</td></tr>}
          {rows.map((row, index) => (row.heading ? (
            <tr key={row._id} className="border-b"><th scope="rowgroup" colSpan={columns.length + (numbered ? 1 : 0)} className="pt-5 pb-2 text-left font-semibold text-navy">{row.heading}</th></tr>
          ) : (
            <tr key={row._id} className={cn('border-b hover:bg-muted', row.bold && 'font-semibold text-navy')}>
              {numbered && <td className="py-2 pr-3 align-top text-muted-foreground">{firstNumber + index}</td>}
              {cells(row)}
            </tr>
          )))}
        </tbody>
        {footer.length > 0 && (
          // A plain tbody, so a printed report shows the totals once, at the end.
          <tbody className="border-t-2 border-navy">
            {footer.map((row) => <tr key={row._id} className={cn('border-b', row.bold && 'font-semibold text-navy')}>{numbered && <td />}{cells(row)}</tr>)}
          </tbody>
        )}
      </table>
    </div>
  );
}

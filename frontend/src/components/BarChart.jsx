import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { cn } from '@/lib/utils';

const short = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

// Round steps for the axis, which always includes zero.
function ticksOf(values) {
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const rough = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((size) => size >= rough);
  const ticks = [];
  for (let count = Math.floor(low / step); count <= Math.ceil(high / step); count += 1) ticks.push(count * step);
  return ticks;
}

// Two bars for each month. `series` is [{ key, label, color }], `rows` hold the amounts of each key,
// and each month is a link to the report behind it: `linkOf(row)`. The same figures are there as a table.
export function BarChart({ title, series, rows, labelOf, linkOf, empty }) {
  const money = useMoney();
  const headingId = useId();
  const [asTable, setAsTable] = useState(false);
  const values = rows.flatMap((row) => series.map(({ key }) => row[key]));
  const hasValues = values.some(Boolean);
  const ticks = hasValues ? ticksOf(values) : [];
  const [bottom, top] = [ticks[0], ticks.at(-1)];
  const place = (value) => ((value - bottom) / (top - bottom)) * 100;

  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        <h2 id={headingId} className="text-lg font-semibold">{title}</h2>
        <ul className="flex gap-4 text-sm">
          {series.map(({ key, label, color }) => <li key={key} className="flex items-center gap-1.5"><span className={cn('size-3 rounded-xs', color)} />{label}</li>)}
        </ul>
        {hasValues && <Button variant="link" size="sm" className="ml-auto px-0" onClick={() => setAsTable(!asTable)}>{asTable ? 'Show chart' : 'Show table'}</Button>}
      </div>
      {!hasValues ? <p className="border-y py-10 text-muted-foreground">{empty}</p> : asTable ? (
        <table className="appear w-full text-sm">
          <caption className="sr-only">{title}</caption>
          <thead><tr className="border-b-2 border-navy text-navy"><th scope="col" className="py-2 text-left">Month</th>{series.map(({ key, label }) => <th key={key} scope="col" className="py-2 text-right">{label}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.month} className="border-b">
                <th scope="row" className="py-1.5 text-left font-normal"><Link to={linkOf(row)} className="text-primary underline-offset-4 hover:underline">{labelOf(row)}</Link></th>
                {series.map(({ key }) => <td key={key} className="py-1.5 text-right">{money(row[key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="appear flex gap-2">
          <div aria-hidden="true" className="relative h-56 w-11 shrink-0 text-right text-xs text-muted-foreground">
            {ticks.map((tick) => <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${place(tick)}%` }}>{short.format(tick / 100)}</span>)}
          </div>
          <div className="relative min-w-0 flex-1 pb-7">
            <div className="relative h-56">
              {ticks.map((tick) => <div key={tick} className={cn('absolute inset-x-0 border-t', tick === 0 && 'border-input')} style={{ bottom: `${place(tick)}%` }} />)}
              <div className="absolute inset-0 flex">
                {rows.map((row, index) => (
                  <Link key={row.month} to={linkOf(row)} aria-label={`${labelOf(row)}: ${series.map(({ key, label }) => `${label.toLowerCase()} ${money(row[key])}`).join(', ')}`} className="group relative flex min-w-0 flex-1 justify-center gap-0.5 rounded-sm outline-none hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                    {series.map(({ key, color }) => (
                      <span key={key} className="relative h-full w-[30%] max-w-6">
                        {/* A rounded end, and a square one on the line of zero. A minus hangs below it. */}
                        <span className={cn('absolute inset-x-0', color, row[key] < 0 ? 'rounded-b-[4px]' : 'rounded-t-[4px]')} style={{ bottom: `${place(Math.min(0, row[key]))}%`, height: `${(Math.abs(row[key]) / (top - bottom)) * 100}%` }} />
                      </span>
                    ))}
                    <span className="absolute top-full mt-1.5 text-xs whitespace-nowrap text-muted-foreground">{labelOf(row, true)}</span>
                    <span className={cn('pointer-events-none absolute top-1 z-10 hidden rounded-md border bg-popover px-3 py-2 text-left text-sm whitespace-nowrap shadow-md group-hover:block group-focus-visible:block', index < rows.length / 2 ? 'left-1/2' : 'right-1/2')}>
                      <span className="block font-semibold text-navy">{labelOf(row)}</span>
                      {series.map(({ key, label, color }) => <span key={key} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-xs', color)} />{label} <span className="ml-auto pl-4 font-semibold">{money(row[key])}</span></span>)}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

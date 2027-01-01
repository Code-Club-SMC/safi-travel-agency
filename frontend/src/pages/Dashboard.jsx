import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { BarChart } from '@/components/BarChart';
import { LoadError, Loading } from '@/components/Page';
import { useMoney } from '@/hooks/useLedger';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const COUNTS = {
  users: 'Users', 'sale-invoices': 'Tour invoices', 'refund-invoices': 'Refund tour invoices', 'customer-receipts': 'Customer receipts', 'customer-payments': 'Customer payments',
  'supplier-receipts': 'Supplier receipts', 'supplier-payments': 'Supplier payments', 'journal-vouchers': 'Journal vouchers',
};
// The same two colours everywhere: blue for money that comes to us, orange for money that leaves.
const CASH = [{ key: 'cashIn', label: 'Cash in', color: 'bg-primary' }, { key: 'cashOut', label: 'Cash out', color: 'bg-signal' }];
const SALES = [{ key: 'receivable', label: 'Receivable', color: 'bg-primary' }, { key: 'payable', label: 'Payable', color: 'bg-signal' }];
const longMonth = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const monthLabel = ({ month }, isShort) => (isShort ? shortMonth : longMonth).format(new Date(`${month}-01`));
const report = (name, filters) => `/reports/${name}?${new URLSearchParams(filters)}`;

// The last seven months. The server sends only what the user has the right to see, and every figure opens the page behind it.
export function Dashboard() {
  const { data, error, refetch } = useQuery({ queryKey: ['report', 'dashboard'], queryFn: () => api('/dashboard') });
  if (error) return <LoadError error={error} retry={refetch} />;
  if (!data) return <Loading />;
  const { from, to, counts, cash, sales, sale, refund, customers, suppliers, airlines, note } = data;
  if (!counts.length && !cash && !sales && !customers) return null;

  const period = { from, to };
  const inMonth = ({ month }) => {
    const [year, number] = month.split('-').map(Number);
    const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    return { from: `${month}-01`, to: last < to ? last : to };
  };
  const payables = (filters) => report('receivables-payables', { ...period, dateType: 'Adjustment date', ...filters });
  return (
    <div className="appear mb-12">
      <p className="mb-5 text-muted-foreground">From {formatDate(from)} to {formatDate(to)}, in the branches of your reports. Choose a figure to open what is behind it.</p>
      {counts.length > 0 && (
        <ul className="mb-10 grid grid-cols-2 border-y sm:grid-cols-4">
          {counts.map(({ page, count }) => (
            <li key={page} className="flex">
              <Link to={page === 'users' ? '/users' : `/${page}?${new URLSearchParams({ state: 'posted', ...period })}`} className="group flex-1 rounded-sm px-3 py-4 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <span className="block text-2xl leading-tight font-semibold text-navy">{count.toLocaleString('en-US')}</span>
                <span className="text-sm text-primary underline-offset-4 group-hover:underline">{COUNTS[page]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mb-10 grid gap-x-12 gap-y-10 xl:grid-cols-2">
        {cash && <BarChart title="Cash in and out" series={CASH} rows={cash} labelOf={monthLabel} linkOf={(row) => report('cash-in-out', inMonth(row))} empty="No cash moved in these months." />}
        {sales && <BarChart title="Receivable and payable" series={SALES} rows={sales} labelOf={monthLabel} linkOf={(row) => payables(inMonth(row))} empty="Nothing was sold in these months." />}
      </div>
      {sales && (
        <div className="mb-10 grid gap-x-12 gap-y-6 sm:grid-cols-2">
          <Totals title="Sale" amounts={sale} link={payables({ invoiceType: 'Sale' })} />
          <Totals title="Refund" amounts={refund} link={payables({ invoiceType: 'Refund' })} />
        </div>
      )}
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-3">
        {customers && <TopFive title="Top five customers" label="Net receivable" rows={customers} linkOf={(row) => report('customer-performance', { ...period, customer: row._id })} />}
        {suppliers && <TopFive title="Top five suppliers" label="Net payable" rows={suppliers} linkOf={(row) => payables({ supplier: row._id })} />}
        {airlines && <TopFive title="Top five airlines" label="Net receivable" rows={airlines} linkOf={(row) => payables({ airline: row._id })} />}
      </div>
      {note && <p className="mt-6 text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}

function Totals({ title, amounts, link }) {
  const money = useMoney();
  return (
    <section>
      <h2 className="mb-2 border-b pb-2 text-lg font-semibold"><Link to={link} className="underline-offset-4 hover:underline">{title}</Link></h2>
      <dl className="grid grid-cols-2 gap-4">
        {[['Total receivable', amounts.receivable], ['Total payable', amounts.payable]].map(([label, amount]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-lg font-semibold text-navy">{money(amount)}</dd></div>)}
      </dl>
    </section>
  );
}

function TopFive({ title, label, rows, linkOf }) {
  const money = useMoney();
  return (
    <section>
      <h2 className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 border-b pb-2 text-lg font-semibold">{title}<span className="text-sm font-normal text-muted-foreground">{label}</span></h2>
      {!rows.length && <p className="py-3 text-muted-foreground">None in these months.</p>}
      <ol>
        {rows.map((row) => (
          <li key={row._id} className="flex items-baseline justify-between gap-4 border-b py-2.5">
            <span className="min-w-0"><Link to={linkOf(row)} className="text-primary underline-offset-4 hover:underline">{row.name}</Link><span className="block text-sm text-muted-foreground">{row.code}</span></span>
            <span className="font-semibold whitespace-nowrap text-navy">{money(row.amount)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

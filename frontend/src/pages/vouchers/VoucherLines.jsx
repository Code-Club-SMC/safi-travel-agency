import { useMoney } from '@/hooks/useLedger';
import { useMe } from '@/hooks/useMe';
import { formatAmount, rateText, totalOf } from '@/lib/money';

// The rows of a voucher with their totals. `actions` adds a last column with buttons.
export function VoucherLines({ lines, accountOf, ledger, withBranch, actions }) {
  const money = useMoney();
  const { data: me } = useMe();
  if (!lines.length) return <p className="border-y py-8 text-muted-foreground">There are no rows yet. Fill in the fields above and choose Add row.</p>;

  const original = (line) => {
    const currency = ledger.currencies.find((item) => item.code === ledger.accounts.find((account) => account._id === line.account)?.currency);
    return line.foreignAmount && `${currency?.code ?? ''} ${formatAmount(line.foreignAmount, 0, currency?.precision)} at ${rateText(line.rate)}`;
  };
  const [debit, credit] = [totalOf(lines, 'debit'), totalOf(lines, 'credit')];
  const head = 'px-3 py-2 font-semibold whitespace-nowrap';
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Rows of the voucher</caption>
        <thead>
          <tr className="border-b-2 border-navy text-navy">
            {withBranch && <th scope="col" className={head}>Branch</th>}
            <th scope="col" className={head}>Account</th>
            <th scope="col" className={head}>Invoice number</th>
            <th scope="col" className={head}>Description</th>
            <th scope="col" className={`${head} text-right`}>Debit</th>
            <th scope="col" className={`${head} text-right`}>Credit</th>
            {actions && <th scope="col" className={head}>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            // eslint-disable-next-line react/no-array-index-key -- rows have no other identity
            <tr key={index} className="border-b [&>td]:px-3 [&>td]:py-2 [&>td]:align-top">
              {withBranch && <td>{me.branches.find((branch) => branch._id === line.branch)?.name}</td>}
              <td>{accountOf(line)}</td>
              <td>{line.invoiceNumber}</td>
              <td>{line.description}{original(line) && <span className="block text-muted-foreground">{original(line)}</span>}</td>
              <td className="text-right">{line.debit ? money(line.debit) : ''}</td>
              <td className="text-right">{line.credit ? money(line.credit) : ''}</td>
              {actions && <td className="!py-1">{actions(line, index)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-navy [&>td]:px-3 [&>td]:py-2">
            <td colSpan={withBranch ? 4 : 3}>Total{debit !== credit && <span className="font-normal text-signal">. Debits and credits differ by {money(Math.abs(debit - credit))}.</span>}</td>
            <td className="text-right">{money(debit)}</td>
            <td className="text-right">{money(credit)}</td>
            {actions && <td />}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

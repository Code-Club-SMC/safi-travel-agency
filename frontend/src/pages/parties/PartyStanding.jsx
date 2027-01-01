import { Link } from 'react-router';
import { DataTable } from '@/components/DataTable';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { formatDate } from '@/lib/format';
import { PARTIES, showForeign, standing } from '@/lib/parties';
import { RECEIPT_RIGHTS } from '@/lib/receipts';
import { addressOf } from '@/reports/columns';

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

// What a customer, supplier, officer or staff member owes now, above their form.
export function PartyStanding({ kind, party, currency, companyCurrency, branches }) {
  const money = useMoney();
  const can = useCan();
  const { balances, linked, linkedBalance } = party;
  const balance = sum(balances, 'balance');
  const words = (row) => (currency.isForeign ? standing(row.foreign, showForeign(currency)) : standing(row.balance, money));
  const inCompany = (amount) => currency.isForeign && <span className="block text-sm text-muted-foreground">In {companyCurrency}: {standing(amount, money)}</span>;
  const other = linked && PARTIES[kind === 'customer' ? 'supplier' : 'customer'];
  const block = (label, value, more) => <div><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold text-navy">{value}{more}</dd></div>;

  // What we owe the customer adds to what they can still buy.
  const left = party.creditLimit === null ? null : party.creditLimit - balance;
  return (
    <dl aria-label="Balance now" className="mb-8 flex flex-wrap items-start gap-x-12 gap-y-4 border-y py-4">
      <div>
        <dt className="text-sm text-muted-foreground">Balance now</dt>
        <dd className="text-xl font-semibold text-navy">{words({ balance, foreign: sum(balances, 'foreign') })}{inCompany(balance)}</dd>
      </div>
      {balances.length > 1 && balances.map((row) => <div key={row.branch}>{block(branches.find((branch) => branch._id === row.branch)?.name, words(row), inCompany(row.balance))}</div>)}
      {kind === 'customer' && block('Credit limit', party.creditLimit === null ? 'No limit' : party.creditLimit ? money(party.creditLimit) : 'No credit')}
      {kind === 'customer' && left !== null && block('Used', money(Math.max(0, balance)))}
      {kind === 'customer' && left !== null && (left < 0
        ? <div><dt className="text-sm text-muted-foreground">Over the limit by</dt><dd className="font-semibold text-destructive">{money(-left)}</dd></div>
        : block('Available', money(left)))}
      {linked && block(`As ${other.what}`, can(`${other.name}:update`) ? <Link to={`/${other.name}/${linked._id}`} viewTransition className="text-primary underline-offset-4 hover:underline">{standing(linkedBalance, money)}</Link> : standing(linkedBalance, money), <span className="block text-sm font-normal text-muted-foreground">{linked.name}</span>)}
      {linked && block('Together', standing(balance + linkedBalance, money))}
    </dl>
  );
}

// The latest documents that make up the balance.
export function PartyDocuments({ documents, currency, companyCurrency, branches }) {
  const money = useMoney();
  const can = useCan();
  const linkOf = (row) => (row.kind === 'receipt' ? RECEIPT_RIGHTS.some(can) : row.kind !== 'opening' && can('journal-vouchers:view')) && addressOf({ ...row, type: row.typeName });
  const columns = [
    { label: 'Date', value: (row) => formatDate(row.date), className: 'whitespace-nowrap' },
    { label: 'Number', className: 'whitespace-nowrap', value: (row) => (linkOf(row) ? <Link to={linkOf(row)} viewTransition className="text-primary underline-offset-4 hover:underline">{row.number}</Link> : row.number) },
    { label: 'Type', value: (row) => row.typeName },
    { label: 'Description', value: (row) => row.description },
    ...(branches.length > 1 ? [{ label: 'Branch', value: (row) => branches.find((branch) => branch._id === row.branch)?.name }] : []),
    { label: 'Amount', className: 'whitespace-nowrap', value: (row) => (currency.isForeign ? <>{standing(row.foreign, showForeign(currency))}<span className="block text-muted-foreground">In {companyCurrency}: {standing(row.amount, money)}</span></> : standing(row.amount, money)) },
    { label: 'Locked', value: (row) => (row.locked ? 'Yes' : '') },
  ];
  return (
    <>
      <DataTable caption="Documents" rows={documents} columns={columns} empty="Nothing has been posted to this account yet." />
      {documents.length === 100 && <p className="mt-3 text-sm text-muted-foreground">These are the latest 100. The ledger reports show all of them.</p>}
    </>
  );
}

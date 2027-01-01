import { RefreshCw } from 'lucide-react';
import { LoadError, Loading, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDate } from '@/lib/format';
import { formatAmount, parseAmount } from '@/lib/money';

export const itemKey = ({ document, branch }) => `${document} ${branch}`;
const EMPTY = { amount: '', adjustment: '', adjustmentKind: '', credit: '' };
const FIELDS = ['amount', 'adjustment', 'credit'];
const TAX = 'Tax held back';

// The typed rows as the server wants them, with the first problem in words.
export function readItems(rows, items, precision) {
  let problem = '';
  const read = Object.entries(rows).map(([key, row]) => {
    const [document, branch] = key.split(' ');
    const item = items.find((one) => itemKey(one) === key);
    const name = item?.number ?? 'A document';
    const [amount, adjustment, credit] = FIELDS.map((field) => parseAmount(row[field] || '0', precision));
    if ([amount, adjustment, credit].includes(null)) problem ||= `${name}: enter amounts like 1,500.50.`;
    else if (!item && (amount || adjustment || credit)) problem ||= 'One of the chosen documents has nothing due any more. Refresh the list and choose again.';
    else if (item && amount + adjustment + credit > item.open) problem ||= `${name}: receipt, D/T and credit together are more than the ${formatAmount(item.open, 0, precision)} that is due.`;
    return { document, branch, amount: amount ?? 0, adjustment: adjustment ?? 0, credit: credit ?? 0, adjustmentKind: adjustment ? row.adjustmentKind || 'Discount' : '' };
  }).filter((row) => row.amount || row.adjustment || row.credit);
  return { rows: read, problem };
}

// The open documents of the party, and how much of this money settles each of them.
export function ReceiptItems({ form, page, purpose, items: { data, error, refetch, isFetching }, precision, currency, companyCurrency, company, received, rowError, children }) {
  const { rows } = form.values;
  const [side, creditSide] = purpose.out ? ['credit', 'debit'] : ['debit', 'credit'];
  const due = data?.items.filter((item) => item.side === side) ?? [];
  const credits = data?.items.filter((item) => item.side === creditSide) ?? [];
  const withAdjustment = ['customer-receipt', 'customer-payment', 'supplier-payment'].includes(purpose.value);
  const withCredit = Boolean(purpose.credits);
  const show = (amount) => formatAmount(amount, 0, precision);
  const rowOf = (item) => rows[itemKey(item)] ?? EMPTY;
  const value = (item, field) => parseAmount(rowOf(item)[field] || '0', precision) ?? 0;
  const sum = (field) => due.reduce((total, item) => total + value(item, field), 0);
  const [applied, adjusted, used] = FIELDS.map(sum);
  const available = credits.reduce((total, item) => total + item.open, 0);
  const remaining = received - applied;

  const set = (item, changes) => form.set('rows', { ...rows, [itemKey(item)]: { ...rowOf(item), ...changes } });
  const text = (amount) => (amount > 0 ? show(amount) : '');
  // A tick pays as much of the document as the money allows.
  function tick(item, on) {
    if (!on) { const { [itemKey(item)]: _removed, ...others } = rows; return form.set('rows', others); }
    if (!received) return form.fail({ ...(form.values.mode === 'Multi' ? { parts: 'Enter the amounts first. Then tick what they pay.' } : { amount: 'Enter the amount first. Then tick what it pays.' }) });
    return set(item, { amount: text(Math.min(item.open - value(item, 'adjustment') - value(item, 'credit'), remaining + value(item, 'amount'))) });
  }
  const applyCredits = (item) => set(item, { credit: text(Math.min(item.open - value(item, 'amount') - value(item, 'adjustment'), available - used + value(item, 'credit'))) });

  const isTicked = (item) => FIELDS.some((field) => rowOf(item)[field]);
  const input = (item, field, label) => <Input inputMode="decimal" aria-label={`${label} for ${item.number}`} value={rowOf(item)[field]} onChange={(event) => set(item, { [field]: event.target.value })} className="h-8 w-28 text-right" />;
  const title = purpose.party === 'customer' || purpose.party === 'supplier' ? 'Invoices, refund bills and credit memos' : 'Open documents';
  const head = 'px-2 py-2 font-semibold whitespace-nowrap';
  const columns = [['Original amount'], ['Due amount'], ...(withAdjustment ? [['D/T']] : []), ...(withCredit ? [['Credit']] : []), [purpose.out ? 'Payment' : 'Receipt']];
  const summary = [
    [page.amountLabel ?? 'Amount', received], ['Applied', applied], ['Remaining', remaining, remaining < 0],
    ...(withCredit ? [['Available credit', available], ['Used credit', used], ['Remaining credit', available - used, available < used]] : []),
    ...(withAdjustment ? [['Adjustment', adjusted]] : []),
  ];
  return (
    <Section title={title} description="Tick what this money pays. What is left over stays on the account and can be used later." actions={<Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}><RefreshCw /> Refresh</Button>}>
      {error ? <LoadError error={error} retry={refetch} /> : !data ? <Loading /> : (
        <>
          {withCredit && available > 0 && <p className="mb-4 rounded-md bg-muted p-3 text-sm">There is unused credit of {show(available)}: {credits.map((item) => item.number).join(', ')}. To use it, find an item in the table and choose "Use credits".</p>}
          {!due.length ? <p className="border-y py-8 text-muted-foreground">Nothing is due. The whole amount stays on the account.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">{title}</caption>
                <thead>
                  <tr className="border-b-2 border-navy text-navy">
                    <th scope="col" className={head}>Tick</th><th scope="col" className={head}>Number</th><th scope="col" className={head}>Type</th><th scope="col" className={head}>Date</th>
                    {columns.map(([label]) => <th key={label} scope="col" className={`${head} text-right`}>{label}</th>)}
                    {withCredit && <th scope="col" className={head}>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {due.map((item) => (
                    <tr key={itemKey(item)} className="border-b [&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle">
                      <td><Checkbox aria-label={`Pay ${item.number}`} checked={isTicked(item)} onCheckedChange={(on) => tick(item, on === true)} className="border-input" /></td>
                      <td className="whitespace-nowrap">{item.number}{item.invoiceNumber && <span className="block text-muted-foreground">{item.invoiceNumber}</span>}</td>
                      <td>{item.typeName}</td>
                      <td className="whitespace-nowrap">{formatDate(item.documentDate)}</td>
                      <td className="text-right whitespace-nowrap">{show(item.original)}</td>
                      <td className="text-right whitespace-nowrap">{show(item.open)}</td>
                      {withAdjustment && (
                        <td>
                          <div className="flex justify-end gap-1">
                            {input(item, 'adjustment', 'Discount or tax')}
                            {purpose.value === 'customer-receipt' && rowOf(item).adjustment && (
                              <Select value={rowOf(item).adjustmentKind || 'Discount'} onValueChange={(kind) => set(item, { adjustmentKind: kind })}>
                                <SelectTrigger size="sm" aria-label={`Kind of D/T for ${item.number}`} className="w-32"><SelectValue /></SelectTrigger>
                                <SelectContent position="popper"><SelectItem value="Discount">Discount</SelectItem><SelectItem value={TAX}>{TAX}</SelectItem></SelectContent>
                              </Select>
                            )}
                          </div>
                        </td>
                      )}
                      {withCredit && <td><div className="flex justify-end">{input(item, 'credit', 'Credit used')}</div></td>}
                      <td><div className="flex justify-end">{input(item, 'amount', purpose.out ? 'Payment' : 'Receipt')}</div></td>
                      {withCredit && <td><Button type="button" variant="outline" size="sm" disabled={!available} onClick={() => applyCredits(item)}>Use credits</Button></td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold text-navy [&>td]:px-2 [&>td]:py-2">
                    <td colSpan={4}>Total</td>
                    <td className="text-right">{show(due.reduce((total, item) => total + item.original, 0))}</td>
                    <td className="text-right">{show(due.reduce((total, item) => total + item.open, 0))}</td>
                    {withAdjustment && <td className="text-right">{show(adjusted)}</td>}
                    {withCredit && <td className="text-right">{show(used)}</td>}
                    <td className="text-right">{show(applied)}</td>
                    {withCredit && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {rowError && <p role="alert" className="mt-3 text-sm text-destructive">{rowError}</p>}
          {children}
          <dl aria-label="Amount for selected items" className="mt-6 ml-auto w-full max-w-sm text-sm">
            <p className="mb-1 font-semibold text-navy">Amount for selected items{currency !== companyCurrency && `, in ${currency}`}</p>
            {summary.map(([label, amount, isWrong]) => <div key={label} className="flex justify-between border-b py-1.5"><dt>{label}</dt><dd className={isWrong ? 'font-semibold text-destructive' : ''}>{show(amount)}</dd></div>)}
            <div className="flex justify-between py-1.5 font-semibold text-navy"><dt>{purpose.out ? 'Payment' : 'Received'} in {companyCurrency}</dt><dd>{company === null ? '' : formatAmount(company)}</dd></div>
          </dl>
        </>
      )}
    </Section>
  );
}

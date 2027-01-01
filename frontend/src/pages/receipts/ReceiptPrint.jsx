import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { LoadError, Loading, Page } from '@/components/Page';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { amountInWords, formatAmount } from '@/lib/money';
import { receiptPage } from '@/lib/receipts';
import { cell, defaultFile, DefaultPaper, Facts, fileHeading, PaperHead, PrintPage, useLetterhead } from '@/pages/vouchers/PrintPage';
import { Signatures } from '@/reports/Signatures';

// The three print-outs of a receipt or payment: "report", "default", and "thermal" for a narrow slip.
export function ReceiptPrint() {
  const { id, layout } = useParams();
  const ledger = useLedger();
  const { data: receipt, error, refetch } = useQuery({ queryKey: ['receipts', id], queryFn: () => api(`/receipts/${id}`) });
  if (error) return <Page title="Print receipt"><LoadError error={error} retry={refetch} /></Page>;
  if (!receipt || !ledger.data) return <Page title="Print receipt"><Loading /></Page>;
  const Layout = { default: DefaultLayout, thermal: ThermalLayout }[layout] ?? ReportLayout;
  return <Layout receipt={receipt} ledger={ledger.data} page={{ title: `Print ${receipt.number}`, back: { to: `/${receiptPage(receipt.purpose).name}/${id}`, label: 'Back to receipt' } }} />;
}

function DefaultLayout({ receipt, page }) {
  const { data: me } = useMe();
  const letters = useLetterhead(receipt.branch);
  return <PrintPage {...page} file={defaultFile(receipt, me, letters)}><DefaultPaper document={receipt} /></PrintPage>;
}

const amountColumn = (precision) => ({ label: 'Amount', amount: (row) => row.amount, zero: true, precision });
const SIGNED = ['Prepared by', 'Chief accountant'];
function ReportLayout({ receipt, ledger, page }) {
  const letters = useLetterhead(receipt.branch);
  const money = useMoney();
  const { precision = 2 } = ledger.currencies.find((item) => item.code === receipt.target.currency) ?? {};
  const inOwn = receipt.target.currency !== ledger.currency ? ` in ${receipt.target.currency}` : '';
  const numberOf = (row) => row.invoiceNumber || row.number;
  const total = (rows) => rows.reduce((sum, row) => sum + row.amount, 0);
  const settled = receipt.rows.map((row) => ({ number: numberOf(row), amount: row.amount + row.adjustment }));
  const remaining = receipt.remaining.map((row) => ({ number: numberOf(row), amount: row.open }));
  const words = amountInWords(receipt.amount);
  const title = receipt.type.title;
  const facts = {
    'Voucher date': formatDate(receipt.date), 'Voucher number': receipt.number,
    [receipt.out ? 'Paid with thanks to' : 'Received with thanks from']: receipt.printName || receipt.party?.name || receipt.target.title,
  };
  const footerOf = (rows) => [{ bold: true, number: 'Total', amount: total(rows) }];
  const lists = receipt.party ? [['Allocated invoices', 'Number', settled, precision], [`Remaining balance${inOwn}`, 'Invoice number', remaining, precision]] : [];
  const payment = [{ number: receipt.chequeNumber || receipt.reference || receipt.mode, amount: receipt.amount }];
  const file = {
    heading: fileHeading(title, letters, receipt, facts, { words, names: SIGNED }),
    tables: [...lists, ['Payment details', 'Cheque or ref number', payment, 2]].map(([name, label, rows, digits]) => ({ title: name, columns: [{ label, text: (row) => row.number, width: 30 }, amountColumn(digits)], rows, footer: footerOf(rows) })),
  };
  const table = (name, label, rows, show) => (
    <div key={name} className="mb-5">
      <h3 className="mb-1 font-semibold">{name}</h3>
      <table className="w-full border-collapse text-left">
        <thead><tr><th scope="col" className={cell}>{label}</th><th scope="col" className={`${cell} text-right`}>Amount</th></tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.number}><td className={cell}>{row.number}</td><td className={`${cell} text-right`}>{show(row.amount)}</td></tr>)}
          <tr className="font-semibold"><td className={cell}>Total</td><td className={`${cell} text-right`}>{show(total(rows))}</td></tr>
        </tbody>
      </table>
    </div>
  );
  return (
    <PrintPage {...page} file={file} files={['Excel', 'PDF', 'Word']}>
      <PaperHead title={title} state={receipt.state} branch={receipt.branch} />
      <Facts facts={facts} />
      <div className="grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
        {lists.length > 0 && <div>{lists.map(([name, label, rows, digits]) => table(name, label, rows, (amount) => formatAmount(amount, 0, digits)))}</div>}
        <div>{table('Payment details', 'Cheque or ref number', payment, money)}</div>
      </div>
      <p className="border border-foreground px-2 py-1 font-semibold">{words}</p>
      <p className="mt-5">Remarks: {receipt.remarks}</p>
      <p>Printed on: {formatDate(today())}</p>
      <Signatures names={SIGNED} preparedBy={receipt.preparedBy} />
    </PrintPage>
  );
}

// A slip for an 80 mm printer.
function ThermalLayout({ receipt, page }) {
  const money = useMoney();
  const { data: me } = useMe();
  const letters = useLetterhead(receipt.branch);
  const facts = {
    'Account code': receipt.target.code, 'Account title': receipt.target.title, 'Voucher number': receipt.number, 'Voucher date': formatDate(receipt.date),
    'Ref/cheque no.': receipt.chequeNumber || receipt.reference, 'Cheque status': receipt.chequeStatus, Description: receipt.remarks || receipt.printName,
  };
  return (
    <PrintPage {...page} file={defaultFile(receipt, me, letters)} files={['PDF']} className="print-slip max-w-80 p-4">
      <div className="mb-3 text-center">
        <img src={letters.logo} alt="" className="mx-auto mb-2 max-h-16 max-w-24 object-contain" />
        {letters.lines.map((line, index) => <p key={line} className={index ? 'text-xs' : 'font-semibold'}>{line}</p>)}
        <h2 className="mt-2 border-y border-foreground py-1 text-base font-semibold">Receipt voucher</h2>
        {receipt.state !== 'posted' && <p className="font-semibold">{receipt.state === 'draft' ? 'Draft, not posted' : receipt.state === 'bounced' ? 'Bounced' : 'Deleted'}</p>}
      </div>
      <dl>{Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-0.5"><dt className="shrink-0 font-semibold">{label}</dt><dd className="text-right break-words">{value}</dd></div>)}</dl>
      <p className="my-3 flex justify-between border-y-2 border-foreground py-1 text-base font-semibold"><span>Voucher total</span><span>{money(receipt.amount)}</span></p>
      <p>Received by: {receipt.preparedBy}</p>
      <p className="mt-3 text-center text-xs">This is a computer generated receipt. No signature is required.</p>
      <p className="text-center text-xs">Printed on {formatDate(today())}</p>
    </PrintPage>
  );
}

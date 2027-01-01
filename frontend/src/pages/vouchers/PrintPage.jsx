// What all print-outs of vouchers and receipts share: the buttons, the letterhead, and the layout "voucher default".
import { FileSpreadsheet, FileText, FileType, Printer } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { useMe } from '@/hooks/useMe';
import { formatDate } from '@/lib/format';
import { amountInWords, totalOf } from '@/lib/money';
import { cn } from '@/lib/utils';
import { letterhead } from '@/reports/letterhead';
import { SIGNATURES, Signatures } from '@/reports/Signatures';
import { saveExcel, savePdf, saveWord } from '@/reports/reportFiles';

const STATES = { draft: 'Draft, not posted', bounced: 'Bounced', deleted: 'Deleted' };
export const cell = 'border border-foreground px-2 py-1';

// `file` is { heading, tables } for Excel and PDF. `children` draws the paper, and `above` stands over it on the screen only.
export function PrintPage({ title, back, file, files = ['Excel', 'PDF'], className = 'max-w-4xl', above, children }) {
  const money = useMoney();
  const paperRef = useRef(null);
  const make = (work) => Promise.resolve(work()).catch(() => toast.error('The file could not be made. Try again.'));
  const { heading, tables } = file;
  const buttons = {
    Excel: [FileSpreadsheet, () => saveExcel(heading, tables, { money })],
    PDF: [FileText, () => savePdf(heading, tables, { money, logo: paperRef.current.querySelector('[data-logo]'), corner: paperRef.current.querySelector('[data-corner]') })],
    Word: [FileType, () => saveWord(heading, paperRef.current)],
  };
  return (
    <Page
      title={title}
      actions={(
        <>
          <Button size="sm" onClick={() => window.print()}><Printer /> Print</Button>
          {files.map((name) => { const [Icon, work] = buttons[name]; return <Button key={name} size="sm" variant="outline" onClick={() => make(work)}><Icon /> {name}</Button>; })}
          {back.to ? <Button size="sm" variant="ghost" asChild><Link to={back.to}>{back.label}</Link></Button> : <Button size="sm" variant="ghost" onClick={back.onClick}>{back.label}</Button>}
        </>
      )}
    >
      {above}
      <div ref={paperRef} className={cn('print-upright mx-auto border p-6 text-sm print:max-w-none print:border-0 print:p-0', className)}>{children}</div>
    </Page>
  );
}

export function useLetterhead(branchId) {
  const { data: me } = useMe();
  return letterhead(me, me.branches.find((item) => item._id === (branchId?._id ?? branchId))?.name);
}
export function PaperHead({ title, state, branch, logo: hasLogo = true }) {
  const { logo, lines } = useLetterhead(branch);
  return (
    <div className="relative mb-6 flex min-h-24 flex-col items-center justify-center text-center sm:px-28">
      {hasLogo && <img data-logo src={logo} alt="" className="mb-2 max-h-24 max-w-28 object-contain sm:absolute sm:top-0 sm:left-0 sm:mb-0" />}
      {lines.map((line, index) => <p key={line} className={index ? '' : 'text-lg font-semibold text-navy'}>{line}</p>)}
      <h2 className="mt-2 text-lg font-semibold">{title}</h2>
      {STATES[state] && <p className="font-semibold text-signal">{STATES[state]}</p>}
    </div>
  );
}
export const Facts = ({ facts }) => (
  <dl className="mb-5 grid grid-cols-2 gap-x-8 gap-y-1">
    {Object.entries(facts).map(([label, value]) => <div key={label} className="flex gap-2"><dt className="font-semibold">{label}:</dt><dd>{value}</dd></div>)}
  </dl>
);
export const fileHeading = (title, { lines }, document, facts, { words, names = SIGNATURES }) => ({
  title, lines, fileName: document.number, period: Object.entries(facts).filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('   '),
  ending: [words, document.remarks && `Remarks: ${document.remarks}`, names.map((name) => `${name}: ${name === 'Prepared by' ? document.preparedBy : '________________'}`).join('     ')].filter(Boolean),
});

// ---------- The layout "voucher default", of a voucher or a receipt with its `lines` ----------
const defaultFacts = (document) => ({ 'Voucher number': document.number, 'Voucher date': formatDate(document.date), 'Ref/cheque no.': document.chequeNumber || document.reference, 'Cheque status': document.chequeStatus });
export function voucherColumns(document, me, isReport) {
  const rowBranch = (line) => ['BT', 'FT'].includes(document.type.standard) && me.branches.find((item) => item._id === line.branch)?.name;
  return [
    !isReport && { label: 'Reference', text: (line) => line.invoiceNumber || document.reference },
    { label: 'Account code', text: (line) => line.account.code },
    { label: 'Account title', text: (line) => [line.account.title, rowBranch(line)].filter(Boolean).join(', '), width: 34 },
    { label: 'Description', text: (line) => line.description, width: 34 },
    { label: 'Debit', amount: (line) => line.debit, zero: true },
    { label: 'Credit', amount: (line) => line.credit, zero: true },
    isReport && { label: 'Currency', text: (line) => line.account.currency, width: 10 },
  ].filter(Boolean);
}
// A receipt between two branches has lines in both, so its total is the money that moved and not the sum of its lines.
const voucherTotal = ({ amount, lines }) => amount ?? totalOf(lines, 'debit');
export const voucherFooter = ({ lines }) => [{ bold: true, account: { code: '', title: 'Total', currency: '' }, description: '', debit: totalOf(lines, 'debit'), credit: totalOf(lines, 'credit') }];

// `letters` is the answer of useLetterhead.
export const defaultFile = (document, me, letters) => ({
  heading: fileHeading(document.type.title, letters, document, defaultFacts(document), { words: amountInWords(voucherTotal(document)) }),
  tables: [{ columns: voucherColumns(document, me), rows: document.lines, footer: voucherFooter(document) }],
});

export function VoucherTable({ document, isReport, words }) {
  const money = useMoney();
  const { data: me } = useMe();
  const columns = voucherColumns(document, me, isReport);
  const [total] = voucherFooter(document);
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full border-collapse text-left">
        <thead><tr>{columns.map(({ label, amount }) => <th key={label} scope="col" className={`${cell} ${amount ? 'text-right' : ''}`}>{label}</th>)}</tr></thead>
        <tbody>
          {/* eslint-disable-next-line react/no-array-index-key -- rows have no other identity */}
          {document.lines.map((line, index) => <tr key={index}>{columns.map(({ label, text, amount }) => <td key={label} className={`${cell} ${amount ? 'text-right' : ''}`}>{amount ? money(amount(line)) : text(line)}</td>)}</tr>)}
          <tr className="font-semibold">
            <td colSpan={isReport ? 3 : 4} className={`${cell} ${isReport ? '' : 'text-right'}`}>{isReport ? words : 'Total'}</td>
            <td className={`${cell} text-right`}>{money(total.debit)}</td>
            <td className={`${cell} text-right`}>{money(total.credit)}</td>
            {isReport && <td className={cell} />}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function DefaultPaper({ document }) {
  const money = useMoney();
  const total = voucherTotal(document);
  return (
    <>
      <PaperHead title={document.type.title} state={document.state} branch={document.branch} />
      <Facts facts={defaultFacts(document)} />
      <VoucherTable document={document} />
      <p className="mt-5 flex justify-between gap-4 border border-foreground px-2 py-1"><span>{amountInWords(total)}</span><span className="shrink-0">Voucher total {money(total)}</span></p>
      <p className="mt-5">Remarks: {document.remarks}</p>
      <Signatures preparedBy={document.preparedBy} />
    </>
  );
}

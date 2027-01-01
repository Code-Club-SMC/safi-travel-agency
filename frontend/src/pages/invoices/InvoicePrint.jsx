import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { CheckField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { useLedger } from '@/hooks/useLedger';
import { api } from '@/lib/api';
import { paperOf } from '@/lib/invoicePapers';
import { PRINTS } from '@/lib/invoices';
import { cn } from '@/lib/utils';
import { cell, fileHeading, PaperHead, PrintPage, useLetterhead } from '@/pages/vouchers/PrintPage';
import { cellText } from '@/reports/cells';
import { Signatures } from '@/reports/Signatures';

const START = { branch: true, logo: true, psf: false, sp: false };
export function InvoicePrint() {
  const { id, layout } = useParams();
  const ledger = useLedger();
  const { data, error, refetch } = useQuery({ queryKey: ['invoices', id], queryFn: () => api(`/invoices/${id}`) });
  const [show, setShow] = useState(START);
  const title = PRINTS[layout] ?? PRINTS.report;
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!data || !ledger.data) return <Page title={title}><Loading /></Page>;
  // A voided ticket stays on the paper with only its charge.
  const voided = data.voided.map((booking) => ({ ...booking, isVoid: true, charges: booking.voided.charges, totals: booking.voided.totals }));
  const invoice = { ...data, bookings: [...data.bookings, ...voided].sort((a, b) => a.position - b.position) };
  const { precision = 2 } = ledger.data.currencies.find((item) => item.code === invoice.currency) ?? {};
  const isGross = layout.startsWith('gross');
  return (
    <Printed title={`${title}, ${invoice.number}`} invoice={invoice} paper={paperOf(layout, invoice, { precision, currency: invoice.currency, show })} show={show} back={{ to: `/sale-invoices/${id}`, label: 'Back to invoice' }}>
      {isGross && (
        <div className="no-print mb-5 flex flex-wrap gap-x-8 border-b pb-3">
          {[['branch', 'Show branch name in header'], ['logo', 'Show logo'], ['psf', 'Show PSF'], ['sp', 'Show SP']].map(([key, label]) => <CheckField key={key} label={label} checked={show[key]} onChange={(on) => setShow({ ...show, [key]: on })} />)}
        </div>
      )}
    </Printed>
  );
}

// A paper with its buttons. `children` are options above it, which are not printed.
export function Printed({ title, invoice, paper, show = START, back, children }) {
  const letters = useLetterhead(show.branch ? invoice.branch : null);
  const { columns, rows, footer, totals, words, notes, signatures } = paper;
  const lines = totals.map(([label, amount, bold]) => ({ label, amount, bold }));
  const file = {
    heading: fileHeading(paper.title, letters, { ...invoice, remarks: '' }, { ...paper.client, ...paper.document }, { words, names: signatures }),
    tables: [{ columns, rows, footer }, { columns: [{ label: 'Summary', text: (row) => row.label }, { label: `Amount in ${invoice.currency}`, amount: (row) => row.amount, zero: true, precision: paper.precision }], rows: lines }],
  };
  file.heading.ending = [...file.heading.ending, ...notes].filter(Boolean);
  return (
    <PrintPage title={title} back={back} file={file} files={paper.files} className={cn('max-w-6xl', paper.isWide && 'print-wide')} above={children}>
      <InvoicePaper invoice={invoice} paper={paper} show={show} />
    </PrintPage>
  );
}

const FactList = ({ facts }) => (
  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 self-start">
    {Object.entries(facts).map(([label, value]) => <div key={label} className="contents"><dt className="font-semibold">{label}:</dt><dd className="break-words">{value}</dd></div>)}
  </dl>
);
export function InvoicePaper({ invoice, paper, show = START }) {
  const { columns, rows, footer, totals, words, notes, signatures } = paper;
  const right = (column) => (column.amount ? 'text-right whitespace-nowrap' : column.className);
  const line = (row, number) => (
    <tr key={row._id ?? 'total'} className={row.bold ? 'font-semibold' : ''}>
      <td className={cell}>{number}</td>
      {columns.map((column) => <td key={column.label} className={cn(cell, right(column))}>{cellText(column, row, paper.show)}</td>)}
    </tr>
  );
  return (
    <>
      <PaperHead title={paper.title} state={invoice.type === 'Quotation' ? undefined : invoice.state} branch={show.branch ? invoice.branch : null} logo={show.logo} />
      <div className="mb-5 grid gap-x-10 gap-y-4 sm:grid-cols-2 print:grid-cols-2"><FactList facts={paper.client} /><FactList facts={paper.document} /></div>
      <h3 className="mb-1 font-semibold">{paper.listName}</h3>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-left text-[0.8125rem] print:text-[8pt]">
          <thead><tr><th scope="col" className={cell}>No.</th>{columns.map((column) => <th key={column.label} scope="col" className={cn(cell, right(column))}>{column.label}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => line(row, index + 1))}{footer.map((row) => line(row, ''))}</tbody>
        </table>
      </div>
      <dl className="mt-5 ml-auto grid w-full max-w-sm break-inside-avoid grid-cols-[1fr_auto] gap-x-8">
        {totals.map(([label, amount, bold]) => <div key={label} className={cn('col-span-2 grid grid-cols-subgrid py-0.5', bold && 'border-t border-foreground font-semibold')}><dt>{label}{bold && ` (${invoice.currency})`}</dt><dd className="text-right">{paper.show(amount)}</dd></div>)}
      </dl>
      {words && <p className="mt-4 border-t border-foreground pt-1 font-semibold">{words}</p>}
      {signatures.length > 0 && <Signatures names={signatures} preparedBy={invoice.preparedBy} />}
      {notes.map((note) => <p key={note} className="mt-4">{note}</p>)}
    </>
  );
}

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText, Printer, TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { AccountField } from '@/components/AccountField';
import { Pagination } from '@/components/DataTable';
import { CheckField, Field, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { missing, useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { readRows, saveSample } from '@/pages/parties/importFile';
import { hasTotals } from '@/reports/cells';
import { letterhead } from '@/reports/letterhead';
import { Signatures } from '@/reports/Signatures';
import { saveExcel, savePdf } from '@/reports/reportFiles';
import { ReportTable } from '@/reports/ReportTable';

// Every report uses this page.
// `filters` come after From and To: { name, label, type, required, first, ...input }, where type is 'text', 'date', 'select', 'account', 'tick' or 'file'.
// Ticks with the same `group` stand together under that name. A file has `columns` and `maxRows`, and its rows are sent with the report.
// `columns` is a list, or a function of the filters and the answer that returns one. See cells.js.
// A report with several tables answers with `sections`: { key, title, table, rows, footer }, and `columns` then also gets the section.
// `dated` is false for a report without a period, `numbered` adds a "No." column, and `size` is the rows on a page.
// `signatures` are the names below lines to sign on, `download` adds a button of its own: { label, make(answer) }, `excelOnly` leaves out Print and PDF, and `printOnly` leaves out the files.
// An answer with a `letter` shows that in place of its table: { to, subject, text, company }.
export function ReportPage({ filters, dated = true, ...report }) {
  const [address, setAddress] = useSearchParams();
  const applied = Object.fromEntries(address); // the filters live in the address, so Back and Reload keep the report
  const fileFilter = filters.find((filter) => filter.type === 'file');
  const [file, setFile] = useState(null); // the address cannot hold a file, so after a reload it is chosen again
  const [round, setRound] = useState(0);
  const hasRun = (!dated || Boolean(applied.from && applied.to)) && filters.every(({ name, required, type }) => !required || (type === 'file' ? file : applied[name]));
  const start = { ...(dated && { from: today(), to: today() }), ...Object.fromEntries(filters.map(({ name, type, first }) => [name, first ?? (type === 'tick' ? false : '')])) };
  const form = useForm(() => {
    const ticks = filters.filter((filter) => filter.type === 'tick').map(({ name }) => [name, applied[name] === 'true']);
    return hasRun && address.size ? { ...start, ...applied, ...Object.fromEntries(ticks) } : start;
  });
  const [options, setOptions] = useState({ branch: true, logo: true });

  function run(event) {
    event.preventDefault();
    const required = Object.fromEntries(filters.filter((filter) => filter.required).map(({ name, label }) => [name, label]));
    const problems = missing(form.values, { ...(dated && { from: 'From date', to: 'To date' }), ...required });
    if (dated && !problems.from && !problems.to && form.values.from > form.values.to) problems.to = 'The To date must be the same as or after the From date.';
    if (Object.keys(problems).length) return form.fail(problems);
    if (fileFilter) { setFile(form.values[fileFilter.name]); setRound(round + 1); }
    return setAddress(Object.fromEntries(Object.entries(form.values).filter(([name, value]) => value && name !== fileFilter?.name)));
  }

  function reset() {
    form.setValues(start);
    form.fail({});
    setFile(null);
    setAddress({});
  }

  const fields = { select: SelectField, account: AccountField, file: FileField };
  const ticks = filters.filter((filter) => filter.type === 'tick');
  const tick = ({ name, label }) => <CheckField key={name} label={label} checked={form.values[name]} onChange={(on) => form.set(name, on)} />;
  return (
    <Page title={report.title}>
      <form noValidate onSubmit={run} className="no-print mb-8 border-b pb-6">
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {dated && <TextField form={form} name="from" label="From" type="date" required />}
          {dated && <TextField form={form} name="to" label="To" type="date" required />}
          {filters.filter((filter) => filter.type !== 'tick').map(({ type, first: _first, ...filter }) => {
            const Control = fields[type] ?? TextField;
            return <Control key={filter.name} form={form} {...filter} {...(type === 'date' && { type })} />;
          })}
        </div>
        <div className="my-3 flex flex-wrap gap-x-8">
          {ticks.filter((filter) => !filter.group).map(tick)}
          <CheckField label="Show branch name in header" checked={options.branch} onChange={(branch) => setOptions({ ...options, branch })} />
          <CheckField label="Show logo" checked={options.logo} onChange={(logo) => setOptions({ ...options, logo })} />
        </div>
        {[...new Set(ticks.map((filter) => filter.group).filter(Boolean))].map((group) => (
          <fieldset key={group} className="mb-3">
            <legend className="text-sm font-medium text-navy">{group}</legend>
            <div className="flex flex-wrap gap-x-6">{ticks.filter((filter) => filter.group === group).map(tick)}</div>
          </fieldset>
        ))}
        <div className="flex gap-2">
          <Button type="submit">{report.runLabel ?? 'Filter'}</Button>
          <Button type="button" variant="outline" onClick={reset}>Reset</Button>
        </div>
      </form>
      {hasRun && <Report key={`${address} ${round}`} {...report} file={file} round={round} applied={applied} options={options} />}
    </Page>
  );
}

// An Excel file. It is read here, and only its rows are sent.
function FileField({ form, name, label, required, columns, maxRows, sample, hint }) {
  async function choose(file) {
    form.set(name, '');
    if (!file) return;
    try {
      form.set(name, { name: file.name, ...await readRows(file, { columns, maxRows }) });
    } catch (problem) {
      form.fail({ [name]: problem.message });
    }
  }
  return (
    <Field label={label} required={required} error={form.errors[name]} hint={<>{hint} <button type="button" onClick={() => saveSample(sample, columns)} className="text-primary underline underline-offset-4">Download sample</button></>} className="sm:col-span-2">
      {(attributes) => <Input {...attributes} type="file" accept=".xlsx" onChange={(event) => choose(event.target.files[0])} />}
    </Field>
  );
}

const Letter = ({ to, subject, text, company }) => (
  <article className="mx-auto max-w-2xl py-4">
    <p className="mb-6">{formatDate(today())}</p>
    {to.map((line) => <p key={line}>{line}</p>)}
    <p className="my-6 font-semibold">Subject: {subject}</p>
    <p className="mb-4">Dear Sir or Madam,</p>
    <p className="mb-10 whitespace-pre-line">{text}</p>
    <p className="mb-14">Yours faithfully,</p>
    <p className="font-semibold">{company}</p>
  </article>
);

function Report({ title, path, columns: wanted, applied, options, empty, numbered, size = 25, file, round, signatures = [], download, excelOnly, printOnly }) {
  const { data: me } = useMe();
  const money = useMoney();
  const logoRef = useRef(null);
  const [view, setView] = useState({ page: 1, size });
  const [whole, setWhole] = useState(null); // the answer with every row, only while printing
  const [busy, setBusy] = useState(false);
  const load = (more) => (file ? api(path, { method: 'POST', body: { ...applied, rows: file.rows } }) : api(`${path}?${new URLSearchParams({ ...applied, ...more })}`));
  const { data, error, refetch } = useQuery({ queryKey: ['report', path, applied, view, round], queryFn: () => load(view), placeholderData: keepPreviousData, staleTime: 0 });
  if (error) return <LoadError error={error} retry={refetch} />;
  if (!data) return <Loading />;

  const footerOf = (footer) => footer?.map((row) => ({ ...row, showZero: true }));
  const columnsOf = (answer, section) => (typeof wanted === 'function' ? wanted(applied, answer, section) : wanted);
  const tablesOf = (answer) => (answer.sections
    ? answer.sections.map((section) => ({ title: section.title, columns: columnsOf(answer, section), rows: section.rows, footer: footerOf(section.footer) }))
    : [{ columns: columnsOf(answer), rows: answer.rows, footer: footerOf(answer.footer) }]);
  const branchNames = me.branches.filter((item) => me.reportingBranches.includes(item._id)).map((item) => item.name).join(', ');
  const { logo, lines } = letterhead(me, options.branch && branchNames);
  const headingOf = (answer) => ({
    title,
    lines,
    period: `${applied.from && applied.to ? `From ${formatDate(applied.from)} to ${formatDate(applied.to)}. ` : ''}Printed ${formatDate(today())}.`,
    notes: [answer.subtitle, answer.error, answer.note].filter(Boolean),
    ending: [...answer.ending ?? [], signatures.map((name) => `${name}: ________________`).join('     ')].filter(Boolean),
  });

  // Print, Excel and PDF cover every row, not only the page on screen. Their rows, totals and notes come from one answer, because somebody may post meanwhile.
  async function withAllRows(work) {
    setBusy(true);
    try {
      await work(await load({ all: true }));
    } catch (problem) {
      if (problem.status !== 401) toast.error(problem.status === undefined ? 'The file could not be made. Try again.' : problem.message);
    } finally {
      setBusy(false);
    }
  }
  const print = (answer) => {
    flushSync(() => setWhole(answer));
    window.print();
    setWhole(null);
  };

  const shown = whole ?? data;
  const heading = headingOf(shown);
  const table = { numbered, money };
  const disabled = busy || (!data.total && !tablesOf(data).some((one) => hasTotals(one.columns, one.footer)));
  return (
    <div className="appear">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {!excelOnly && <Button variant="outline" size="sm" disabled={disabled} onClick={() => withAllRows(print)}><Printer /> Print</Button>}
        {!printOnly && <Button variant="outline" size="sm" disabled={disabled} onClick={() => withAllRows((answer) => saveExcel(headingOf(answer), tablesOf(answer), table))}><FileSpreadsheet /> Excel</Button>}
        {!excelOnly && !printOnly && <Button variant="outline" size="sm" disabled={disabled} onClick={() => withAllRows((answer) => savePdf(headingOf(answer), tablesOf(answer), { ...table, logo: options.logo && logoRef.current }))}><FileText /> PDF</Button>}
        {download && <Button size="sm" disabled={disabled} onClick={() => withAllRows(download.make)}><Download /> {download.label}</Button>}
      </div>
      <div className="relative mb-5 flex min-h-24 flex-col items-center justify-center text-center sm:px-28">
        {options.logo && <img ref={logoRef} src={logo} alt="" className="mb-2 max-h-24 max-w-28 object-contain sm:absolute sm:top-0 sm:left-0 sm:mb-0" />}
        {heading.lines.map((line, index) => <p key={line} className={index ? 'text-sm' : 'text-lg font-semibold text-navy'}>{line}</p>)}
        <h2 className="mt-2 text-lg font-semibold">{title}</h2>
        {shown.subtitle && <p className="font-semibold">{shown.subtitle}</p>}
        <p className="text-sm text-muted-foreground">{heading.period}</p>
      </div>
      {shown.error && <p role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-destructive p-3 font-semibold text-destructive"><TriangleAlert className="size-5 shrink-0" />{shown.error}</p>}
      {shown.note && <p className="mb-4 text-sm text-muted-foreground">{shown.note}</p>}
      {shown.letter ? <Letter {...shown.letter} /> : tablesOf(shown).map((one) => (
        <section key={one.title ?? title} className={one.title && 'mb-8'}>
          {one.title && <h3 className="mb-1 text-base font-semibold">{one.title}</h3>}
          <ReportTable {...table} columns={one.columns} rows={one.rows} footer={one.footer} firstNumber={whole || data.sections ? 1 : (view.page - 1) * view.size + 1} caption={one.title ?? title} empty={empty} />
        </section>
      ))}
      {shown.sections?.length === 0 && <p className="border-y py-8 text-muted-foreground">{empty}</p>}
      {shown.ending?.map((line) => <p key={line} className="mt-4 border-t pt-3 text-sm font-semibold">{line}</p>)}
      {signatures.length > 0 && <div className="hidden print:block"><Signatures names={signatures} /></div>}
      {!data.sections && !data.letter && <Pagination {...view} total={data.total} onChange={setView} />}
    </div>
  );
}

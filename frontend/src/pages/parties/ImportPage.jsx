import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileCheck, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { DataTable } from '@/components/DataTable';
import { Field } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { standing } from '@/lib/parties';
import { readRows, saveSample } from '@/pages/parties/importFile';

const countText = (count, what) => `${count} ${count === 1 ? what.slice(0, -1) : what}`; // "1 ticket", "2 tickets"

// `kind` is an item of IMPORTS, or INVOICE_IMPORT. Choose a file, see what it would do, and then save all of it or nothing.
export function ImportPage({ kind: { name, title, what, path = `/imports/${name}`, right = `import-${name}` } }) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [file, setFile] = useState(null); // { name, rows, numbers }: `numbers` are the row numbers in Excel
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0); // a new round empties the file box, so the same file can be chosen again
  const { data: setup, error, refetch } = useQuery({ queryKey: ['imports', name], queryFn: () => api(path) });
  const send = useMutation({
    mutationFn: ({ rows, fileName, save }) => api(path, { method: 'POST', body: { rows, fileName, save } }),
    onSuccess: async (result) => {
      if (!result.saved) return;
      setRound(round + 1);
      toast.success(`${countText(result.rows, what)} imported`);
      await Promise.all(['invoices', 'customers', 'suppliers', 'party-options', 'subsidiary-accounts', 'ledger-options', 'report', 'self-check'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    },
    onError: (failure) => setProblem(failure.fields ? Object.values(failure.fields)[0] : failure.message),
  });
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!setup) return <Page title={title}><Loading /></Page>;

  async function choose(chosen) {
    setFile(null);
    setProblem('');
    send.reset();
    if (!chosen) return;
    try {
      const next = { name: chosen.name, ...await readRows(chosen, setup) };
      setFile(next);
      send.mutate({ rows: next.rows, fileName: next.name, save: false });
    } catch (failure) {
      setProblem(failure.message);
    }
  }
  const result = send.data;
  const ready = result && !result.saved && !result.errors.length;
  return (
    <Page title={title} actions={<Button variant="outline" onClick={() => saveSample(name, setup.columns)}><Download /> Download sample</Button>}>
      <Section title="File" description={`An Excel file (.xlsx) with the headings of the sample in its first row, and at most ${setup.maxRows} rows. Delete the example row of the sample first.`}>
        {can(`${right}:create`)
          ? (
            <Field key={round} label="Choose file" required error={problem} hint="It is checked first. Nothing is saved until you press Import." className="max-w-xl">
              {(attributes) => <Input {...attributes} type="file" accept=".xlsx" onChange={(event) => choose(event.target.files[0])} />}
            </Field>
          )
          : <p>You can download the sample, but you do not have the right to import.</p>}
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-primary">Which columns can the file have?</summary>
          <p className="mt-2 max-w-prose text-muted-foreground">Required: {setup.columns.filter((column) => column.required).map((column) => column.label).join(', ')}. Others can be left out: {setup.columns.filter((column) => !column.required).map((column) => column.label).join(', ')}.</p>
        </details>
      </Section>
      {send.isPending && <p role="status" className="text-muted-foreground">{send.variables.save ? 'Saving' : 'Checking'} {send.variables.rows.length} rows. This takes up to half a minute…</p>}
      {result && !send.isPending && <Result result={result} file={file} what={what} />}
      {ready && !send.isPending && (
        <div className="flex justify-end border-t pt-4">
          <Button onClick={() => send.mutate({ rows: file.rows, fileName: file.name, save: true })}><Upload /> Import {result.rows} {result.rows === 1 ? 'row' : 'rows'}</Button>
        </div>
      )}
    </Page>
  );
}

function Result({ result, file, what }) {
  const money = useMoney();
  const { errors, warnings, totals = [], openingEquity, rows, saved, openingDate, invoices } = result;
  if (errors.length) {
    return (
      <Section title={`${errors.length} ${errors.length === 1 ? 'problem' : 'problems'} to correct`} description="Nothing was saved. Correct these in Excel, save the file, and choose it again.">
        <DataTable caption="Problems in the file" rows={errors.map((error, index) => ({ ...error, _id: index }))} columns={[{ label: 'Row in Excel', value: (error) => file.numbers[error.row - 2] }, { label: 'What is wrong', value: (error) => error.message }]} />
      </Section>
    );
  }
  const sum = (key) => totals.reduce((total, row) => total + row[key], 0);
  const [owedToUs, owedByUs] = [sum('owedToUs'), sum('owedByUs')];
  const amount = (key) => ({ className: 'text-right whitespace-nowrap', value: (row) => (row[key] ? money(row[key]) : '') });
  const equity = (balance) => (balance ? `${money(Math.abs(balance))} ${balance > 0 ? 'Dr' : 'Cr'}` : '0');
  return (
    <>
      <p className="mb-6 flex items-start gap-2 font-semibold text-navy"><FileCheck className="size-5 shrink-0" />{saved ? `Imported: ${countText(rows, what)}.` : `The file is correct: ${countText(rows, what)}. Compare the totals below with where the file came from, then press Import.`}</p>
      {warnings.map((warning) => <p key={warning} className="mb-4 max-w-prose border-l-4 border-[#c2410c] pl-3">{warning}</p>)}
      {invoices && (
        <Section title="Invoices in this file" description={saved ? 'They are saved as drafts. Check them, and then post them.' : 'They will be saved as drafts, and nothing is posted.'}>
          <DataTable
            caption="Invoices" rows={invoices.map((one, index) => ({ ...one, _id: one._id ?? index, isSaved: Boolean(saved) }))}
            columns={[
              { label: 'Invoice', value: (one) => (one.isSaved ? <Link to={`/sale-invoices/${one._id}`} className="text-primary underline-offset-4 hover:underline">{one.number}</Link> : one.number) }, { label: 'Name on invoice', value: (one) => one.name }, { label: 'Tickets', className: 'text-right', value: (one) => one.tickets },
              { label: 'Receivable', ...amount('total') }, { label: 'Payable', ...amount('payable') },
            ]}
          />
        </Section>
      )}
      {totals.length > 0 && (
        <Section title="Opening balances in this file" description={`They count from ${openingDate}.`}>
          <dl className="mb-6 flex flex-wrap gap-x-12 gap-y-3">
            {[['They owe us', money(owedToUs)], ['We owe them', money(owedByUs)], ['Together', standing(owedToUs - owedByUs, money)]].map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold text-navy">{value}</dd></div>)}
          </dl>
          <DataTable caption="Totals" rows={totals} columns={[{ label: 'Name', value: (row) => row.name }, { label: 'Rows', value: (row) => row.count }, { label: 'They owe us', ...amount('owedToUs') }, { label: 'We owe them', ...amount('owedByUs') }]} />
          <h3 className="mt-8 mb-2 text-base font-semibold">Opening balance equity</h3>
          <DataTable caption="Opening balance equity by branch" rows={openingEquity} columns={[{ label: 'Branch', value: (row) => row.name }, { label: 'Before', className: 'text-right', value: (row) => equity(row.before) }, { label: 'After', className: 'text-right', value: (row) => equity(row.after) }]} />
        </Section>
      )}
    </>
  );
}

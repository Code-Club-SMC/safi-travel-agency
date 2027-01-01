import { SearchField } from '@/components/AccountField';
import { BulkPrint } from '@/components/BulkPrint';
import { SelectField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { asOptions } from '@/hooks/useLists';
import { useMe } from '@/hooks/useMe';
import { formatDate } from '@/lib/format';
import { paperOf } from '@/lib/invoicePapers';
import { InvoicePaper } from '@/pages/invoices/InvoicePrint';
import { usePartyOptions } from '@/reports/parties';

const INVOICES = { title: 'Bulk invoice print', name: 'bulk-invoices', what: 'invoice', number: [{ label: 'Invoice number', value: (row) => row.number }, { label: 'Invoice date', value: (row) => formatDate(row.date) }] };
const REFUNDS = { title: 'Bulk refund print', name: 'bulk-refunds', what: 'refund', number: [{ label: 'Refund number', value: (row) => row.number }, { label: 'Invoice number', value: (row) => row.against }, { label: 'Date', value: (row) => formatDate(row.date) }] };
export const BulkRefunds = () => <BulkInvoices kind={REFUNDS} />;
export function BulkInvoices({ kind: { title: TITLE, name, what, number } = INVOICES }) {
  const parties = usePartyOptions();
  const ledger = useLedger();
  const money = useMoney();
  const { data: me } = useMe();
  const failed = [parties, ledger].find((query) => query.error);
  if (failed) return <Page title={TITLE}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if (!parties.data || !ledger.data) return <Page title={TITLE}><Loading /></Page>;
  const precisionOf = (code) => ledger.data.currencies.find((currency) => currency.code === code)?.precision ?? 2;
  return (
    <BulkPrint
      title={TITLE}
      name={name}
      what={what}
      filters={{ customer: '', branch: '' }}
      columns={[
        ...number, { label: 'Customer name', value: (row) => row.customer }, { label: 'Branch name', value: (row) => row.branch },
        { label: 'Amount', className: 'text-right', value: (row) => money(row.money.total) },
      ]}
      paper={(invoice) => <InvoicePaper invoice={invoice} paper={paperOf('report', invoice, { precision: precisionOf(invoice.currency), currency: invoice.currency })} />}
    >
      {(form) => (
        <>
          <SearchField form={form} name="customer" label="Customer" emptyLabel="All customers" options={asOptions(parties.data.customers)} />
          <SelectField form={form} name="branch" label="Branch" emptyLabel="All" options={me.branches.filter((branch) => me.reportingBranches.includes(branch._id)).map((branch) => ({ value: branch._id, label: branch.name }))} />
        </>
      )}
    </BulkPrint>
  );
}

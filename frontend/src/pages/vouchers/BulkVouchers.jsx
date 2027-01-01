import { AccountField } from '@/components/AccountField';
import { BulkPrint } from '@/components/BulkPrint';
import { SelectField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { formatDate } from '@/lib/format';
import { DefaultPaper } from '@/pages/vouchers/PrintPage';

const TITLE = 'Bulk voucher print';
export function BulkVouchers() {
  const { data: ledger, error, refetch } = useLedger();
  const money = useMoney();
  if (error) return <Page title={TITLE}><LoadError error={error} retry={refetch} /></Page>;
  if (!ledger) return <Page title={TITLE}><Loading /></Page>;
  return (
    <BulkPrint
      title={TITLE}
      name="bulk-vouchers"
      what="voucher"
      filters={{ account: '', voucherType: '' }}
      columns={[
        { label: 'Voucher date', value: (row) => formatDate(row.date) }, { label: 'Voucher number', value: (row) => row.number }, { label: 'Voucher type', value: (row) => row.type }, { label: 'Account name', value: (row) => row.accountTitle },
        { label: 'Amount', className: 'text-right', value: (row) => money(row.amount) },
      ]}
      paper={(document) => <DefaultPaper document={document} />}
    >
      {(form) => (
        <>
          <AccountField form={form} name="account" label="Account" emptyLabel="All accounts" accounts={ledger.accounts.filter((account) => !account.isControl)} />
          <SelectField form={form} name="voucherType" label="Voucher type" emptyLabel="All" options={ledger.voucherTypes.map((type) => ({ value: type._id, label: type.title }))} />
        </>
      )}
    </BulkPrint>
  );
}

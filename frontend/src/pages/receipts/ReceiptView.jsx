import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Pencil } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { AccountName } from '@/components/AccountField';
import { DataTable } from '@/components/DataTable';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useLedger } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { formatAmount, rateText } from '@/lib/money';
import { receiptPage } from '@/lib/receipts';
import { ReceiptMenu } from '@/pages/receipts/ReceiptMenu';
import { ReceiptAmount, ReceiptStatus } from '@/pages/receipts/Receipts';

export function ReceiptView() {
  const { id } = useParams();
  const can = useCan();
  const { data: ledger } = useLedger();
  const { data: receipt, error, refetch } = useQuery({ queryKey: ['receipts', id], queryFn: () => api(`/receipts/${id}`) });
  if (error) return <Page title="Receipt"><LoadError error={error} retry={refetch} /></Page>;
  if (!receipt || !ledger) return <Page title="Receipt"><Loading /></Page>;

  const page = receiptPage(receipt.purpose);
  const isTransfer = receipt.purpose === 'transfer';
  const { precision = 2 } = ledger.currencies.find((item) => item.code === receipt.target.currency) ?? {};
  const show = (amount) => (amount ? formatAmount(amount, 0, precision) : '');
  const facts = {
    Status: <ReceiptStatus receipt={receipt} />,
    Amount: <ReceiptAmount receipt={receipt} />,
    [receipt.out ? 'Paid to' : 'Received from']: receipt.party?.name ?? <AccountName account={receipt.target} />,
    [isTransfer ? 'From account' : 'Cash or bank account']: <AccountName account={receipt.account} />,
    Branch: receipt.branch.name,
    'To branch': receipt.targetBranch?.name,
    'Voucher type': receipt.type.title,
    'Payment mode': receipt.mode,
    Date: formatDate(receipt.date),
    'Adjustment date': formatDate(receipt.adjustmentDate),
    'Exchange rate': rateText(receipt.rate),
    'Cheque number': receipt.chequeNumber,
    'Cheque status': receipt.state === 'posted' && receipt.chequeStatus,
    'Cleared on': formatDate(receipt.clearedOn),
    'Cleared at the receiving bank': formatDate(receipt.targetClearedOn),
    'Bounced on': formatDate(receipt.bouncedOn),
    'Print name': receipt.printName,
    'Reference no.': receipt.reference,
    'Booking category': receipt.bookingCategory?.name,
    'Cost centre': receipt.costCentre?.title,
    'Discount went to': receipt.discountAccount && <AccountName account={receipt.discountAccount} />,
    'Paid together with': receipt.parts.length > 0 && receipt.parts.map((part, index) => <span key={part._id}>{index > 0 && ', '}<Link to={`/${page.name}/${part._id}`} className="text-primary underline-offset-4 hover:underline">{part.number}</Link></span>),
    'Branch rate': receipt.branchRate !== 1_000_000 && rateText(receipt.branchRate),
    'GOC rate': receipt.groupRate !== 1_000_000 && rateText(receipt.groupRate),
    'Prepared by': receipt.preparedBy,
    Remarks: receipt.remarks,
  };
  const actions = (
    <>
      {can(`${page.name}:update`) && ['draft', 'posted'].includes(receipt.state) && !receipt.locked && <Button asChild><Link to={`/${page.name}/${id}/edit`} viewTransition><Pencil /> {receipt.state === 'posted' ? 'Correct' : 'Edit'}</Link></Button>}
      <ReceiptMenu receipt={receipt} trigger={<Button variant="outline">Actions <ChevronDown /></Button>} />
    </>
  );
  const columns = [
    { label: 'Number', className: 'whitespace-nowrap', value: (row) => <>{row.number}{row.invoiceNumber && <span className="block text-muted-foreground">{row.invoiceNumber}</span>}</> },
    { label: 'Date', value: (row) => formatDate(row.date) },
    { label: 'Original amount', className: 'text-right', value: (row) => show(row.original) },
    { label: 'Settled with this money', className: 'text-right', value: (row) => show(row.amount) },
    { label: 'Discount or tax', className: 'text-right', value: (row) => (row.adjustment ? `${row.adjustmentKind} ${show(row.adjustment)}` : '') },
    { label: 'Still due', className: 'text-right', value: (row) => (row.due === undefined ? '' : formatAmount(row.due, 0, precision)) },
  ];
  return (
    <Page title={receipt.number} actions={actions}>
      <dl className="mb-10 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
      {receipt.party && (
        <Section title={receipt.state === 'posted' ? 'What it settles' : 'What it was entered for'} description={receipt.state === 'posted' ? undefined : 'Nothing is settled while the receipt is not posted.'}>
          <DataTable caption="Settled documents" rows={receipt.rows} rowKey={(row) => `${row.document} ${row.branch}`} columns={columns} empty="No document is chosen. The money stays on the account until it is allocated." />
        </Section>
      )}
      <Section title="History" description="Every change, with the old and new values. Nothing here can be removed."><History entries={receipt.history} /></Section>
      <Button variant="outline" asChild><Link to={`/${page.name}`} viewTransition>Back to {page.title.toLowerCase()}</Link></Button>
    </Page>
  );
}

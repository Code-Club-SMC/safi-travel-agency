import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Pencil } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { AccountName } from '@/components/AccountField';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useLedger } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { rateText } from '@/lib/money';
import { VoucherStatus } from '@/pages/vouchers/JournalVouchers';
import { VoucherLines } from '@/pages/vouchers/VoucherLines';
import { VoucherMenu } from '@/pages/vouchers/VoucherMenu';

export function VoucherView() {
  const { id } = useParams();
  const can = useCan();
  const { data: me } = useMe();
  const { data: ledger } = useLedger();
  const { data: voucher, error, refetch } = useQuery({ queryKey: ['vouchers', id], queryFn: () => api(`/vouchers/${id}`) });
  if (error) return <Page title="Journal voucher"><LoadError error={error} retry={refetch} /></Page>;
  if (!voucher || !ledger) return <Page title="Journal voucher"><Loading /></Page>;

  const branch = me.branches.find((item) => item._id === voucher.branch);
  const facts = {
    Status: <VoucherStatus voucher={voucher} />,
    'Voucher type': voucher.type.title,
    Branch: branch?.name,
    Date: formatDate(voucher.date),
    'Adjustment date': formatDate(voucher.adjustmentDate),
    Reference: voucher.reference,
    'Ticket no.': voucher.ticketNumber,
    'Cheque number': voucher.chequeNumber,
    'Cheque status': voucher.chequeStatus,
    'Branch rate': voucher.branchRate !== 1_000_000 && rateText(voucher.branchRate),
    'GOC rate': voucher.groupRate !== 1_000_000 && rateText(voucher.groupRate),
    'Closing voucher': voucher.closing && 'Yes, it clears Opening balance equity',
    'Prepared by': voucher.preparedBy,
    Remarks: voucher.remarks,
  };
  const actions = (
    <>
      {can('journal-vouchers:update') && voucher.state !== 'deleted' && !voucher.locked && <Button asChild><Link to={`/journal-vouchers/${id}/edit`} viewTransition><Pencil /> {voucher.state === 'posted' ? 'Correct' : 'Edit'}</Link></Button>}
      <VoucherMenu voucher={voucher} trigger={<Button variant="outline">Actions <ChevronDown /></Button>} />
    </>
  );
  return (
    <Page title={voucher.number} actions={actions}>
      <dl className="mb-10 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(facts).filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
      <Section title="Detail" description={voucher.type.standard === 'BT' ? 'When posted, the system adds the settlement line of each branch by itself.' : undefined}>
        <VoucherLines lines={voucher.lines.map((line) => ({ ...line, account: line.account._id }))} accountOf={(line) => <AccountName account={voucher.lines.find((item) => item.account._id === line.account).account} />} ledger={ledger} withBranch={voucher.type.standard === 'BT'} />
      </Section>
      <Section title="History" description="Every change, with the old and new values. Nothing here can be removed.">
        <History entries={voucher.history} />
      </Section>
      <Button variant="outline" asChild><Link to="/journal-vouchers" viewTransition>Back to vouchers</Link></Button>
    </Page>
  );
}
